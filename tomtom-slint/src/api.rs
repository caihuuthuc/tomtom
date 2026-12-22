// Lấy dữ liệu từ Cloudflare Worker (tomtom-cloud).
//
// Pi hỏi /api/version mỗi TOMTOM_POLL_SECONDS giây (mặc định 30). Khi số phiên bản đổi
// (có người thêm/sửa/xoá trên trang quản trị) thì tải /api/state và đồng bộ ảnh.
// Mất mạng thì app vẫn chạy với dữ liệu và ảnh đã có, hiện dòng trạng thái và thử lại.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use chrono::{NaiveDate, NaiveDateTime};
use serde::Deserialize;
use slint::SharedString;
use tokio::sync::Mutex;

use crate::date::get_solar_date_from_naive_date;
use crate::lunar::convert_solar_to_lunar;
use crate::occurrence::StoredEvent;
use crate::{photos, slides, AppWindow, EventRow};

const MAX_PHOTO_BYTES: u64 = 60 * 1024 * 1024;

#[derive(Debug, Deserialize)]
struct VersionResp {
    version: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct State {
    #[allow(dead_code)]
    pub version: i64,
    pub events: Vec<ApiEvent>,
    pub photos: Vec<ApiPhoto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApiEvent {
    pub id: i64,
    pub description: String,
    pub date: Option<String>, // YYYY-MM-DD, sự kiện dương lịch
    pub lunar_day: Option<i64>,
    pub lunar_month: Option<i64>,
    pub lunar_year: Option<i64>,
    pub is_recurring: bool,
    #[serde(default)] // Worker bản cũ không gửi
    pub created_at: Option<String>, // YYYY-MM-DD HH:MM:SS, giờ UTC
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApiPhoto {
    pub id: i64,
    pub rev: String,
}

// ------------------------------------------------------------
// HTTP
// ------------------------------------------------------------

pub struct Client {
    http: reqwest::Client,
    base: String,
    token: String,
}

impl Client {
    pub fn new(base_url: &str, token: &str) -> anyhow::Result<Self> {
        Ok(Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(60))
                .connect_timeout(Duration::from_secs(15))
                .build()?,
            base: base_url.trim_end_matches('/').to_string(),
            token: token.to_string(),
        })
    }

    fn get(&self, path: &str) -> reqwest::RequestBuilder {
        self.http.get(format!("{}{path}", self.base)).bearer_auth(&self.token)
    }

    async fn version(&self) -> Result<i64, String> {
        let resp = self.get("/api/version").send().await.map_err(|e| format!("lỗi mạng: {e}"))?;
        let resp = resp.error_for_status().map_err(|e| format!("lỗi máy chủ: {e}"))?;
        Ok(resp.json::<VersionResp>().await.map_err(|e| format!("dữ liệu lạ: {e}"))?.version)
    }

    pub async fn state(&self) -> Result<State, String> {
        let resp = self.get("/api/state").send().await.map_err(|e| format!("lỗi mạng: {e}"))?;
        let resp = resp.error_for_status().map_err(|e| format!("lỗi máy chủ: {e}"))?;
        resp.json::<State>().await.map_err(|e| format!("dữ liệu lạ: {e}"))
    }

    pub async fn photo_bytes(&self, id: i64) -> Result<Vec<u8>, String> {
        let resp = self
            .get(&format!("/api/photos/{id}"))
            .send()
            .await
            .map_err(|e| format!("lỗi tải ảnh: {e}"))?
            .error_for_status()
            .map_err(|e| format!("lỗi máy chủ: {e}"))?;
        if resp.content_length().is_some_and(|n| n > MAX_PHOTO_BYTES) {
            return Err("ảnh quá lớn".into());
        }
        let bytes = resp.bytes().await.map_err(|e| format!("lỗi tải ảnh: {e}"))?;
        if bytes.is_empty() {
            return Err("ảnh rỗng".into());
        }
        Ok(bytes.to_vec())
    }
}

// ------------------------------------------------------------
// Sự kiện
// ------------------------------------------------------------

/// Sự kiện từ hôm nay tới một tháng sau (kể cả sự kiện lặp lại hằng năm / theo âm lịch).
pub fn upcoming_rows(events: &[ApiEvent], today: NaiveDate) -> Vec<EventRow> {
    let stored = events.iter().filter_map(|e| {
        let date = e.date.as_deref().and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());
        let mut stored = StoredEvent::from_columns(
            e.id,
            e.description.clone(),
            date,
            e.lunar_day,
            e.lunar_month,
            e.lunar_year,
            e.is_recurring,
        )?;
        stored.is_new = e.created_at.as_deref().is_some_and(|s| is_new(s, today));
        Some(stored)
    });
    crate::occurrence::upcoming_rows(stored, today)
}

/// Sự kiện được thêm hôm nay hoặc hôm qua (giờ Việt Nam). Tính theo ngày để nhãn "Mới" tự hết lúc sang ngày.
fn is_new(created_at: &str, today: NaiveDate) -> bool {
    NaiveDateTime::parse_from_str(created_at, "%Y-%m-%d %H:%M:%S")
        .is_ok_and(|t| (today - t.and_utc().with_timezone(&crate::TZ).date_naive()).num_days() <= 1)
}

/// Định dạng một sự kiện cho giao diện (dùng chung với dữ liệu demo).
pub fn event_row(title: &str, date: NaiveDate, today: NaiveDate) -> EventRow {
    let solar = get_solar_date_from_naive_date(date);
    let days_left = (date - today).num_days();

    let lunar = match convert_solar_to_lunar(solar.day, solar.month, solar.year) {
        Ok(l) => format!("{}/{}{}", l.day, l.month, if l.leap { " nhuận" } else { "" }),
        Err(_) => "--".to_string(),
    };
    let countdown = match days_left {
        0 => "Hôm nay".to_string(),
        1 => "Ngày mai".to_string(),
        n => format!("Còn {n} ngày"),
    };
    let short_date = format!("{:02}/{:02}", solar.day, solar.month);

    EventRow {
        title: SharedString::from(title),
        date_label: SharedString::from(format!("{}, {short_date}", solar.weekday)),
        short_date: SharedString::from(short_date),
        countdown: SharedString::from(countdown),
        lunar: SharedString::from(lunar),
        days_left: days_left as i32,
        is_new: false,
    }
}

// ------------------------------------------------------------
// Ảnh
// ------------------------------------------------------------

/// Đưa ảnh đang bật vào cache (đã thu nhỏ), xoá ảnh cũ khỏi cache.
pub async fn sync_photos(client: &Client, cache_dir: &Path, list: &[ApiPhoto]) -> Vec<PathBuf> {
    if let Err(e) = tokio::fs::create_dir_all(cache_dir).await {
        eprintln!("Không tạo được thư mục cache {}: {e}", cache_dir.display());
        return Vec::new();
    }
    let mut paths = Vec::with_capacity(list.len());
    for p in list {
        match photos::get_or_cache(cache_dir, p.id, &p.rev, || client.photo_bytes(p.id)).await {
            Ok(path) => paths.push(path),
            Err(e) => eprintln!("Bỏ qua ảnh {}: {e}", p.id),
        }
    }
    let keep: Vec<i64> = list.iter().map(|p| p.id).collect();
    photos::prune_cache(cache_dir, &keep).await;
    paths
}

// ------------------------------------------------------------
// Vòng lặp nền
// ------------------------------------------------------------

#[derive(Clone)]
pub struct Backend {
    client: Arc<Client>,
    ui: slint::Weak<AppWindow>,
    cache_dir: PathBuf,
    poll: Duration,
    state: Arc<Mutex<Option<State>>>,
}

impl Backend {
    pub fn new(client: Client, ui: slint::Weak<AppWindow>, cache_dir: PathBuf, poll: Duration) -> Self {
        Self { client: Arc::new(client), ui, cache_dir, poll, state: Arc::new(Mutex::new(None)) }
    }

    fn set_status(&self, text: &str) {
        let text = SharedString::from(text);
        let _ = self.ui.upgrade_in_event_loop(move |app| app.set_status(text));
    }

    fn push_events(&self, events: &[ApiEvent]) {
        let rows = upcoming_rows(events, crate::today());
        let _ = self.ui.upgrade_in_event_loop(move |app| crate::set_events(&app, rows));
    }

    /// Sang ngày mới: tính lại "còn N ngày" từ dữ liệu đã có, không cần mạng.
    pub async fn refresh_events(&self) {
        if let Some(state) = self.state.lock().await.as_ref() {
            self.push_events(&state.events);
        }
    }

    async fn reload(&self) -> Result<(), String> {
        let state = self.client.state().await?;
        self.push_events(&state.events);

        // Ảnh: chỉ đồng bộ lại khi danh sách thực sự đổi
        let photos_changed = self.state.lock().await.as_ref().is_none_or(|old| {
            old.photos.len() != state.photos.len()
                || old.photos.iter().zip(&state.photos).any(|(a, b)| a.id != b.id || a.rev != b.rev)
        });
        if photos_changed {
            let paths = sync_photos(&self.client, &self.cache_dir, &state.photos).await;
            let _ = self.ui.upgrade_in_event_loop(move |app| slides::set_paths(&app, paths));
        }

        *self.state.lock().await = Some(state);
        Ok(())
    }

    pub async fn run(self) {
        let mut known: Option<i64> = None;
        loop {
            match self.client.version().await {
                Ok(v) if known != Some(v) => match self.reload().await {
                    Ok(()) => {
                        println!("Đã tải dữ liệu, phiên bản {v}");
                        known = Some(v);
                        self.set_status("");
                    }
                    Err(e) => {
                        eprintln!("Lỗi tải dữ liệu: {e}");
                        self.set_status("Lỗi tải dữ liệu, đang thử lại…");
                    }
                },
                Ok(_) => self.set_status(""),
                Err(e) => {
                    eprintln!("Không kết nối được máy chủ: {e}");
                    self.set_status("Mất kết nối máy chủ, đang thử lại…");
                }
            }
            tokio::time::sleep(self.poll).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_event_until_end_of_next_day() {
        let day = |d| NaiveDate::from_ymd_opt(2026, 12, d).unwrap();
        // 18:00 UTC ngày 21 = 01:00 ngày 22 ở Việt Nam
        assert!(is_new("2026-12-21 18:00:00", day(22)));
        assert!(is_new("2026-12-21 18:00:00", day(23)));
        assert!(!is_new("2026-12-21 18:00:00", day(24)));
        assert!(!is_new("", day(22)));
    }

    #[test]
    fn new_flag_reaches_rows() {
        let event = |id, date: &str, created_at: Option<&str>| ApiEvent {
            id,
            description: "a".into(),
            date: Some(date.into()),
            lunar_day: None,
            lunar_month: None,
            lunar_year: None,
            is_recurring: false,
            created_at: created_at.map(Into::into),
        };
        let events = [event(1, "2026-12-23", None), event(2, "2026-12-24", Some("2026-12-22 02:00:00"))];
        let rows = upcoming_rows(&events, NaiveDate::from_ymd_opt(2026, 12, 22).unwrap());
        assert_eq!(rows.iter().map(|r| r.is_new).collect::<Vec<_>>(), [false, true]);
    }
}
