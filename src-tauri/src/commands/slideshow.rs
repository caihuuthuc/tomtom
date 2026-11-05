use serde::Serialize;
use sqlx::{PgPool, Row};
use std::path::{Path, PathBuf};
use std::time::{UNIX_EPOCH};
use tauri::{AppHandle, Manager};

// =====================================================
// MODEL
// =====================================================

#[derive(Debug, Serialize)]
pub struct Photo {
    pub id: i32,
    pub filepath: String,
}

// =====================================================
// SOURCE TYPE
// =====================================================

enum PhotoSource {
    Remote(String),
    Local(PathBuf),
}

// =====================================================
// PARSE SOURCE
// =====================================================

fn parse_source(value: &str) -> Result<PhotoSource, String> {
    let value = value.trim();

    if value.starts_with("https://") || value.starts_with("http://") {
        return Ok(PhotoSource::Remote(value.to_string()));
    }

    if value.starts_with("file://") {
        let path = value
            .strip_prefix("file://")
            .unwrap();

        return Ok(PhotoSource::Local(PathBuf::from(path)));
    }

    let path = PathBuf::from(value);

    if !path.is_absolute() {
        return Err(format!("Invalid local path: {}", value));
    }

    Ok(PhotoSource::Local(path))
}

// =====================================================
// FILE EXTENSION
// =====================================================

fn get_extension(path: &Path) -> String {
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("jpg")
        .to_lowercase();

    match ext.as_str() {
        "jpg" | "jpeg" | "png" | "webp" | "gif" | "avif" => ext,
        _ => "jpg".to_string(),
    }
}

fn remote_extension(url: &str) -> String {
    let path = url
        .split('?')
        .next()
        .unwrap_or(url);

    get_extension(Path::new(path))
}

// =====================================================
// CACHE SIGNATURE
// =====================================================

async fn get_source_signature(
    source: &PhotoSource,
) -> Result<String, String> {
    match source {
        PhotoSource::Remote(url) => {
            Ok(format!("remote:{}", url))
        }

        PhotoSource::Local(path) => {
            let metadata = tokio::fs::metadata(path)
                .await
                .map_err(|e| {
                    format!(
                        "Cannot read source file {}: {}",
                        path.display(),
                        e
                    )
                })?;

            let modified = metadata
                .modified()
                .map_err(|e| e.to_string())?
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();

            Ok(format!(
                "local:{}:{}:{}",
                path.display(),
                metadata.len(),
                modified
            ))
        }
    }
}

// =====================================================
// DOWNLOAD REMOTE IMAGE
// =====================================================

async fn download_remote(
    client: &reqwest::Client,
    url: &str,
    destination: &Path,
) -> Result<(), String> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Download error: {e}"))?
        .error_for_status()
        .map_err(|e| format!("HTTP error: {e}"))?;

    // Giới hạn kích thước ảnh 20 MB
    if response
        .content_length()
        .is_some_and(|size| size > 20 * 1024 * 1024)
    {
        return Err("Image exceeds 20 MB".to_string());
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Cannot read image: {e}"))?;

    if bytes.is_empty() || bytes.len() > 20 * 1024 * 1024 {
        return Err("Invalid image size".to_string());
    }

    save_temp_file(destination, &bytes).await
}

// =====================================================
// COPY LOCAL IMAGE
// =====================================================

async fn copy_local(
    source: &Path,
    destination: &Path,
) -> Result<(), String> {
    let metadata = tokio::fs::metadata(source)
        .await
        .map_err(|e| format!("Cannot read local image: {e}"))?;

    if !metadata.is_file() {
        return Err("Source is not a file".to_string());
    }

    if metadata.len() > 20 * 1024 * 1024 {
        return Err("Image exceeds 20 MB".to_string());
    }

    let temp_path = destination.with_extension("tmp");

    tokio::fs::copy(source, &temp_path)
        .await
        .map_err(|e| format!("Cannot copy image: {e}"))?;

    tokio::fs::rename(&temp_path, destination)
        .await
        .map_err(|e| format!("Cannot finalize image: {e}"))?;

    Ok(())
}

// =====================================================
// SAVE REMOTE IMAGE
// =====================================================

async fn save_temp_file(
    destination: &Path,
    bytes: &[u8],
) -> Result<(), String> {
    let temp_path = destination.with_extension("tmp");

    tokio::fs::write(&temp_path, bytes)
        .await
        .map_err(|e| format!("Cannot save image: {e}"))?;

    tokio::fs::rename(&temp_path, destination)
        .await
        .map_err(|e| format!("Cannot finalize image: {e}"))?;

    Ok(())
}

// =====================================================
// GET OR DOWNLOAD PHOTO
// =====================================================

async fn get_or_download_photo(
    client: &reqwest::Client,
    photo_dir: &Path,
    id: i32,
    source_value: &str,
) -> Result<PathBuf, String> {
    let source = parse_source(source_value)?;

    let signature = get_source_signature(&source).await?;

    let extension = match &source {
        PhotoSource::Remote(url) => remote_extension(url),
        PhotoSource::Local(path) => get_extension(path),
    };

    let destination = photo_dir.join(format!("{id}.{extension}"));
    let cache_file = photo_dir.join(format!("{id}.cache"));

    // Kiểm tra cache
    let cached_signature = tokio::fs::read_to_string(&cache_file)
        .await
        .unwrap_or_default();

    let cache_exists = tokio::fs::metadata(&destination)
        .await
        .is_ok();

    if cache_exists && cached_signature == signature {
        return Ok(destination);
    }

    // Tải hoặc sao chép ảnh
    match &source {
        PhotoSource::Remote(url) => {
            download_remote(client, url, &destination).await?;
        }

        PhotoSource::Local(path) => {
            copy_local(path, &destination).await?;
        }
    }

    // Lưu metadata cache sau khi tải thành công
    tokio::fs::write(&cache_file, &signature)
        .await
        .map_err(|e| format!("Cannot save cache metadata: {e}"))?;

    Ok(destination)
}

// =====================================================
// TAURI COMMAND
// =====================================================

#[tauri::command]
pub async fn get_slideshow_images(
    app: AppHandle,
    pool: tauri::State<'_, PgPool>,
) -> Result<Vec<Photo>, String> {

    // 1. Query PostgreSQL
    let records = sqlx::query(
        r#"
        SELECT id, file_url
        FROM photos
        WHERE is_active = TRUE
        ORDER BY created_at ASC, id ASC
        "#
    )
    .fetch_all(pool.inner())
    .await
    .map_err(|e| format!("Database error: {e}"))?;

    // 2. Tạo thư mục cache
    let photo_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("photos");

    tokio::fs::create_dir_all(&photo_dir)
        .await
        .map_err(|e| format!("Cannot create photo directory: {e}"))?;

    // 3. HTTP client
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();

    // 4. Xử lý từng ảnh
    for record in records {
        let id: i32 = record
            .try_get("id")
            .map_err(|e| e.to_string())?;

        let file_url: String = record
            .try_get("file_url")
            .map_err(|e| e.to_string())?;

        match get_or_download_photo(
            &client,
            &photo_dir,
            id,
            &file_url,
        )
        .await {
            Ok(filepath) => {
                result.push(Photo {
                    id,
                    filepath: filepath.to_string_lossy().into_owned(),
                });
            }

            Err(error) => {
                eprintln!(
                    "Cannot process photo {}: {}",
                    id,
                    error
                );
            }
        }
    }

    Ok(result)
}

// ======================================
// POSTGRESQL PHOTO LISTENER
// ======================================