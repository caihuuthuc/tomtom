// Dữ liệu mẫu để chạy thử giao diện không cần mạng: `--demo`, `--demo-upcoming`.

use std::path::{Path, PathBuf};

use chrono::Days;
use image::{Rgb, RgbImage};

use crate::EventRow;

/// Số sự kiện mẫu lấy từ TOMTOM_DEMO_EVENTS (mặc định 6) để thử danh sách tự trượt.
/// `upcoming`: bỏ sự kiện hôm nay, sự kiện tiếp theo còn 3 ngày.
pub fn events(upcoming: bool) -> Vec<EventRow> {
    let today = crate::today();
    let count = std::env::var("TOMTOM_DEMO_EVENTS").ok().and_then(|v| v.parse().ok()).unwrap_or(6);
    [
        (0, "Sinh nhật mẹ"),
        (3, "Giỗ ông nội"),
        (9, "Họp lớp cấp 3 tại nhà hàng"),
        (15, "Đám cưới anh Tuấn và chị Lan, tiệc tối lúc 18 giờ"),
        (20, "Đưa bé đi tiêm phòng"),
        (24, "Đóng tiền điện nước"),
        (27, "Tất niên công ty"),
        (30, "Dọn dẹp nhà cửa đón Tết"),
    ]
    .iter()
    .skip(upcoming as usize)
    .take(count)
    .map(|(offset, title)| EventRow {
        is_new: *offset == 9, // để xem thử nhãn "Mới"
        ..crate::api::event_row(title, today + Days::new(*offset), today)
    })
    .collect()
}

/// Tạo vài ảnh gradient (ảnh ngang, ảnh dọc) để thử slideshow.
pub fn photos(dir: &Path) -> anyhow::Result<Vec<PathBuf>> {
    std::fs::create_dir_all(dir)?;
    let specs: [(u32, u32, [u8; 3], [u8; 3]); 3] = [
        (900, 1200, [46, 90, 76], [214, 190, 140]),
        (1600, 1000, [30, 50, 90], [195, 230, 162]),
        (1000, 1300, [168, 56, 43], [240, 220, 180]),
    ];
    let mut out = Vec::new();
    for (i, (w, h, a, b)) in specs.iter().enumerate() {
        let path = dir.join(format!("demo-v2-{i}.jpg"));
        if !path.exists() {
            let img = RgbImage::from_fn(*w, *h, |x, y| {
                let t = (x as f32 / *w as f32 + y as f32 / *h as f32) / 2.0;
                let ring = (((x as f32 - *w as f32 / 2.0).hypot(y as f32 - *h as f32 / 2.0)) / 40.0).sin() * 0.08;
                let mix = |c: usize| {
                    let v = a[c] as f32 * (1.0 - t) + b[c] as f32 * t;
                    (v * (1.0 + ring)).clamp(0.0, 255.0) as u8
                };
                Rgb([mix(0), mix(1), mix(2)])
            });
            img.save(&path)?;
        }
        out.push(path);
    }
    Ok(out)
}
