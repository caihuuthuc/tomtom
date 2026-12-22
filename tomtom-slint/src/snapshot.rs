// Vẽ một khung hình 1920x1080 ra PNG bằng bộ vẽ CPU của Slint (màn hình thật dùng GPU).
// Dùng để xem giao diện mà không cần màn hình (ví dụ qua SSH vào Pi).

use std::rc::Rc;

use anyhow::{anyhow, Context};
use slint::platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType};
use slint::platform::{Platform, WindowAdapter};
use slint::{ComponentHandle, PhysicalSize, Rgb8Pixel};

use crate::{api, demo, init_static, photo_frame, photos, set_events, slides, AppWindow, Config};

const W: u32 = 1920;
const H: u32 = 1080;

struct SnapshotPlatform(Rc<MinimalSoftwareWindow>);

impl Platform for SnapshotPlatform {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}

pub fn run(cfg: &Config) -> anyhow::Result<()> {
    let out = cfg.snapshot.clone().unwrap();

    // Lấy dữ liệu trước (không có vòng lặp sự kiện trong chế độ này)
    let (events, first_photo) = if cfg.demo {
        let photos = demo::photos(&cfg.cache_dir.with_file_name("demo"))?;
        (demo::events(cfg.demo_upcoming), photos.into_iter().next())
    } else {
        let (Some(url), Some(token)) = (&cfg.api_url, &cfg.device_token) else {
            anyhow::bail!("chưa đặt TOMTOM_API_URL / TOMTOM_DEVICE_TOKEN (hoặc dùng --demo)");
        };
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build()?;
        rt.block_on(async {
            let client = api::Client::new(url, token)?;
            let state = client.state().await.map_err(|e| anyhow!(e))?;
            let events = api::upcoming_rows(&state.events, crate::today());
            let photos = api::sync_photos(&client, &cfg.cache_dir, &state.photos).await;
            anyhow::Ok((events, photos.into_iter().next()))
        })?
    };

    let window = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
    slint::platform::set_platform(Box::new(SnapshotPlatform(window.clone())))
        .map_err(|e| anyhow!("{e:?}"))?;
    window.set_size(PhysicalSize::new(W, H));

    let app = AppWindow::new()?;
    init_static(&app, cfg);
    app.set_fade_duration(0); // không vẽ giữa chừng hiệu ứng
    set_events(&app, events);
    if let Some(path) = first_photo {
        let slide = photos::load_display(&path, photo_frame(&app)).map_err(|e| anyhow!(e))?;
        slides::show(&app, slide);
    }
    app.show()?;

    slint::platform::update_timers_and_animations();
    let mut pixels = vec![Rgb8Pixel::default(); (W * H) as usize];
    window.request_redraw();
    window.draw_if_needed(|renderer| {
        renderer.render(&mut pixels, W as usize);
    });

    // --bench: đo thời gian vẽ lại toàn bộ khung hình (trường hợp xấu nhất)
    if cfg.bench {
        let n = 30;
        let start = std::time::Instant::now();
        for _ in 0..n {
            window.request_redraw();
            window.draw_if_needed(|renderer| {
                renderer.render(&mut pixels, W as usize);
            });
        }
        println!("Vẽ toàn khung 1920x1080: {:.1} ms/khung", start.elapsed().as_secs_f64() * 1000.0 / n as f64);
    }

    let raw: Vec<u8> = pixels.iter().flat_map(|p| [p.r, p.g, p.b]).collect();
    image::RgbImage::from_raw(W, H, raw)
        .context("buffer")?
        .save(&out)
        .with_context(|| format!("không ghi được {}", out.display()))?;
    println!("Đã lưu {}", out.display());
    Ok(())
}
