// tomtom - Lịch thông minh, bản giao diện Slint cho Raspberry Pi 4.
//
// Cách chạy:
//   tomtom-slint                    lấy dữ liệu từ Worker (TOMTOM_API_URL, TOMTOM_DEVICE_TOKEN)
//   tomtom-slint --demo             dữ liệu mẫu, không cần mạng
//   tomtom-slint --snapshot a.png   vẽ một khung hình 1920x1080 ra file PNG rồi thoát
//                                   (kèm --demo để dùng dữ liệu mẫu)
//
// Biến môi trường (đặt trong .env cạnh file chạy):
//   TOMTOM_API_URL        địa chỉ Worker, ví dụ https://lich.example.com
//   TOMTOM_DEVICE_TOKEN   khoá thiết bị (giống DEVICE_TOKEN đặt cho Worker)
//   TOMTOM_POLL_SECONDS   bao lâu hỏi máy chủ một lần, mặc định 30
//   TOMTOM_SLIDE_SECONDS  thời gian mỗi ảnh, mặc định 5
//   TOMTOM_FADE_MS        thời gian mờ dần khi chuyển ảnh, mặc định 1500 (0 = chuyển thẳng)
//   TOMTOM_CACHE_DIR      thư mục cache ảnh, mặc định ~/.cache/tomtom/photos
//   TOMTOM_FULLSCREEN     =1 để mở toàn màn hình ở chế độ desktop
//   TOMTOM_THEME          warm (mặc định, xanh rêu) | heritage (cổ điển, đỏ son)
//   TOMTOM_PHOTO_FIT      cover (mặc định, phủ kín khung) | contain (hiện trọn ảnh)

#[allow(dead_code)]
mod date;
#[allow(dead_code)]
mod lunar;

mod almanac;
mod config;
mod api;
mod demo;
mod occurrence;
mod photos;
mod slides;
mod snapshot;

use std::cell::Cell;
use std::rc::Rc;
use std::time::Duration;

use chrono::{NaiveDate, Timelike};
use slint::{ModelRc, SharedString, Timer, TimerMode, VecModel};

slint::include_modules!();

pub use config::Config;

pub const TZ: chrono_tz::Tz = chrono_tz::Asia::Ho_Chi_Minh;

/// Ngày hôm nay theo giờ Việt Nam. Pi thường để múi giờ UTC nên không dùng giờ máy.
pub fn today() -> NaiveDate {
    chrono::Utc::now().with_timezone(&TZ).date_naive()
}

// ------------------------------------------------------------
// Cập nhật giao diện (chạy trên thread giao diện)
// ------------------------------------------------------------

pub fn set_events(app: &AppWindow, rows: Vec<EventRow>) {
    let mut rows = rows.into_iter();
    match rows.next() {
        Some(first) => {
            app.set_next_event(first);
            app.set_has_next(true);
        }
        None => app.set_has_next(false),
    }
    app.set_later_events(ModelRc::new(VecModel::from(rows.collect::<Vec<_>>())));
}

fn update_calendar(app: &AppWindow) {
    let day = today();
    let solar = date::get_solar_date_from_naive_date(day);
    app.set_solar_weekday(solar.weekday.clone().into());
    app.set_solar_date(format!("{:02} tháng {:02}, {}", solar.day, solar.month, solar.year).into());

    match lunar::convert_solar_to_lunar(solar.day, solar.month, solar.year) {
        Ok(l) => {
            app.set_lunar_short(format!("{:02}", l.day).into());
            app.set_lunar_text(format!("{} năm {}", almanac::lunar_full(&l), l.year_can_chi).into());
            app.set_lunar_tag(almanac::lunar_tag(&l).into());
        }
        Err(e) => {
            eprintln!("Lỗi âm lịch: {}", e.message);
            app.set_lunar_short("--".into());
            app.set_lunar_text("--".into());
            app.set_lunar_tag(SharedString::default());
        }
    }
}

fn update_clock(app: &AppWindow) {
    let now = chrono::Utc::now().with_timezone(&TZ);
    app.set_hours(format!("{:02}", now.hour()).into());
    app.set_minutes(format!("{:02}", now.minute()).into());
    app.set_seconds(format!("{:02}", now.second()).into());
}

/// Điền đồng hồ, lịch, thời gian chuyển ảnh: dùng chung cho app và chế độ chụp màn hình.
pub fn init_static(app: &AppWindow, cfg: &Config) {
    Theme::get(app).set_heritage(cfg.heritage);
    app.set_photo_contain(cfg.photo_contain);
    app.set_fade_duration(cfg.fade.as_millis() as i64);
    update_clock(app);
    update_calendar(app);
}

// ------------------------------------------------------------

fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    let cfg = match Config::load() {
        Ok(cfg) => cfg,
        Err(errors) => {
            eprintln!("Cấu hình không hợp lệ:");
            for e in &errors {
                eprintln!("  - {e}");
            }
            std::process::exit(2);
        }
    };

    if cfg.snapshot.is_some() {
        return snapshot::run(&cfg);
    }

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    slides::init(runtime.handle().clone());

    let app = AppWindow::new()?;
    init_static(&app, &cfg);
    if cfg.fullscreen {
        app.window().set_fullscreen(true);
    }

    // Nguồn dữ liệu. `on_new_day` chạy khi sang ngày mới để tính lại "Còn N ngày".
    let on_new_day: Option<Box<dyn Fn()>> = if cfg.demo {
        set_events(&app, demo::events());
        slides::set_paths(&app, demo::photos(&cfg.cache_dir.with_file_name("demo"))?);
        let weak = app.as_weak();
        Some(Box::new(move || {
            if let Some(app) = weak.upgrade() {
                set_events(&app, demo::events());
            }
        }))
    } else if let (Some(url), Some(token)) = (&cfg.api_url, &cfg.device_token) {
        app.set_status("Đang kết nối máy chủ…".into());
        let client = api::Client::new(url, token)?;
        let backend = api::Backend::new(client, app.as_weak(), cfg.cache_dir.clone(), cfg.poll);
        runtime.spawn(backend.clone().run());
        let handle = runtime.handle().clone();
        Some(Box::new(move || {
            let b = backend.clone();
            handle.spawn(async move { b.refresh_events().await });
        }))
    } else {
        eprintln!("Chưa đặt TOMTOM_API_URL / TOMTOM_DEVICE_TOKEN (trong .env). Dùng --demo để chạy thử.");
        app.set_status("Chưa cấu hình máy chủ".into());
        None
    };

    // Đồng hồ mỗi giây (chỉ vùng chữ số được vẽ lại); sang ngày mới thì cập nhật lịch và sự kiện.
    let clock_timer = Timer::default();
    {
        let weak = app.as_weak();
        let last_day = Cell::new(today());
        clock_timer.start(TimerMode::Repeated, Duration::from_secs(1), move || {
            let Some(app) = weak.upgrade() else { return };
            let now = chrono::Utc::now().with_timezone(&TZ);
            update_clock(&app);
            let day = now.date_naive();
            if day != last_day.get() {
                last_day.set(day);
                println!("Sang ngày mới: {day}");
                update_calendar(&app);
                if let Some(f) = &on_new_day {
                    f();
                }
            }
        });
    }

    let slide_timer = Timer::default();
    {
        let weak = app.as_weak();
        slide_timer.start(TimerMode::Repeated, cfg.slide_interval, move || {
            if let Some(app) = weak.upgrade() {
                slides::advance(&app);
            }
        });
    }

    let _keep = Rc::new((clock_timer, slide_timer));
    app.run()?;
    runtime.shutdown_timeout(Duration::from_secs(1));
    Ok(())
}
