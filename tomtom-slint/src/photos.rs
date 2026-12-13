// Cache ảnh cho slideshow: ảnh tải từ Worker được thu nhỏ rồi lưu trên thẻ SD.
//
// Khác bản Tauri: ảnh được thu nhỏ NGAY KHI CACHE về vừa khung slideshow và
// xoay đúng chiều theo EXIF. Ảnh điện thoại 12 MP giải nén ra ~36–48 MB RAM;
// sau khi thu về ~1340x1040 chỉ còn ~4 MB, giải mã lại mỗi lần chuyển ảnh rất nhanh.

use std::path::{Path, PathBuf};

use image::imageops::FilterType;
use image::{DynamicImage, ImageDecoder, ImageReader};
use slint::{Rgb8Pixel, SharedPixelBuffer};

/// Kích thước tối đa của ảnh trong cache: khung slideshow ở 1920x1080
/// là 1920 - 520 (sidebar) - 3*20 (khoảng cách) = 1340 x 1040.
pub const MAX_W: u32 = 1340;
pub const MAX_H: u32 = 1040;
/// Đổi số này khi đổi cách xử lý ảnh để cache cũ tự làm lại.
const CACHE_VERSION: u32 = 1;

/// Giải mã, xoay theo EXIF, thu nhỏ vừa khung, lưu JPEG.
fn process_to_cache(bytes: &[u8], destination: &Path) -> Result<(), String> {
    let reader = ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut decoder = reader.into_decoder().map_err(|e| format!("không giải mã được: {e}"))?;
    let orientation = decoder.orientation().map_err(|e| e.to_string())?;
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| format!("không giải mã được: {e}"))?;
    img.apply_orientation(orientation);

    if img.width() > MAX_W || img.height() > MAX_H {
        img = img.resize(MAX_W, MAX_H, FilterType::Triangle);
    }
    let rgb = img.to_rgb8();

    let tmp = destination.with_extension("tmp");
    {
        let file = std::fs::File::create(&tmp).map_err(|e| format!("không ghi được cache: {e}"))?;
        let mut writer = std::io::BufWriter::new(file);
        let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, 90);
        enc.encode_image(&rgb).map_err(|e| format!("không ghi được cache: {e}"))?;
    }
    std::fs::rename(&tmp, destination).map_err(|e| format!("không ghi được cache: {e}"))?;
    Ok(())
}

/// Lấy ảnh `id` từ cache; nếu chưa có hoặc `rev` đã đổi thì gọi `fetch` để tải ảnh gốc
/// rồi thu nhỏ vào cache. `rev` là chuỗi bất kỳ đổi khi ảnh đổi.
pub async fn get_or_cache<F, Fut>(cache_dir: &Path, id: i64, rev: &str, fetch: F) -> Result<PathBuf, String>
where
    F: FnOnce() -> Fut,
    Fut: std::future::Future<Output = Result<Vec<u8>, String>>,
{
    let sig = format!("v{CACHE_VERSION}:{MAX_W}x{MAX_H}:{rev}");
    let destination = cache_dir.join(format!("{id}.jpg"));
    let sig_file = cache_dir.join(format!("{id}.cache"));

    let cached_sig = tokio::fs::read_to_string(&sig_file).await.unwrap_or_default();
    if cached_sig == sig && tokio::fs::metadata(&destination).await.is_ok() {
        return Ok(destination);
    }

    let bytes = fetch().await?;
    let dest = destination.clone();
    tokio::task::spawn_blocking(move || process_to_cache(&bytes, &dest))
        .await
        .map_err(|e| e.to_string())??;

    tokio::fs::write(&sig_file, &sig)
        .await
        .map_err(|e| format!("không ghi được cache: {e}"))?;
    Ok(destination)
}

/// Xoá ảnh trong cache không còn trong danh sách đang bật (thẻ SD có hạn).
/// Chỉ đụng tới file dạng `<số>.jpg` / `<số>.cache` / `<số>.tmp` trong thư mục cache.
pub async fn prune_cache(cache_dir: &Path, keep: &[i64]) {
    let Ok(mut dir) = tokio::fs::read_dir(cache_dir).await else { return };
    while let Ok(Some(entry)) = dir.next_entry().await {
        let path = entry.path();
        let (Some(stem), Some(ext)) = (
            path.file_stem().and_then(|s| s.to_str()),
            path.extension().and_then(|s| s.to_str()),
        ) else {
            continue;
        };
        if !matches!(ext, "jpg" | "cache" | "tmp") {
            continue;
        }
        if let Ok(id) = stem.parse::<i64>() {
            if !keep.contains(&id) {
                let _ = tokio::fs::remove_file(&path).await;
            }
        }
    }
}

/// Đọc ảnh đã cache thành buffer cho Slint (gọi ở thread nền).
pub fn load_display(path: &Path) -> Result<SharedPixelBuffer<Rgb8Pixel>, String> {
    let img = image::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let rgb = img.to_rgb8();
    Ok(SharedPixelBuffer::clone_from_slice(rgb.as_raw(), rgb.width(), rgb.height()))
}
