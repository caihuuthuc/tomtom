// Slideshow: chỉ giữ 2 ảnh trong RAM (đang hiện + ảnh trước đó để làm hiệu ứng mờ dần).
// Ảnh tiếp theo được giải mã ở thread nền rồi mới đưa lên giao diện.
// Mọi hàm ở đây chạy trên thread giao diện.

use std::cell::RefCell;
use std::path::PathBuf;

use slint::{ComponentHandle, Image};

use crate::glass::Slide;
use crate::{photos, AppWindow};

#[derive(Default)]
struct State {
    paths: Vec<PathBuf>,
    index: usize,
    loading: bool,
    generation: u64,
    runtime: Option<tokio::runtime::Handle>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

pub fn init(runtime: tokio::runtime::Handle) {
    STATE.with_borrow_mut(|s| s.runtime = Some(runtime));
}

/// Danh sách ảnh mới (từ DB hoặc demo): hiện ngay ảnh đầu tiên.
pub fn set_paths(app: &AppWindow, paths: Vec<PathBuf>) {
    let first = STATE.with_borrow_mut(|s| {
        s.generation += 1;
        s.paths = paths;
        s.index = 0;
        s.paths.first().cloned()
    });
    match first {
        Some(path) => load(app, path),
        None => {
            app.set_has_slides(false);
            app.set_slide_a(Image::default());
            app.set_slide_b(Image::default());
        }
    }
}

/// Gọi theo chu kỳ: chuyển sang ảnh kế tiếp.
pub fn advance(app: &AppWindow) {
    let next = STATE.with_borrow_mut(|s| {
        if s.loading || s.paths.len() < 2 {
            return None;
        }
        s.index = (s.index + 1) % s.paths.len();
        Some(s.paths[s.index].clone())
    });
    if let Some(path) = next {
        load(app, path);
    }
}

fn load(app: &AppWindow, path: PathBuf) {
    let (generation, runtime) = STATE.with_borrow_mut(|s| {
        s.loading = true;
        (s.generation, s.runtime.clone())
    });
    let frame = crate::photo_frame(app);
    let weak = app.as_weak();
    let job = move || {
        let result = photos::load_display(&path, frame);
        let _ = weak.upgrade_in_event_loop(move |app| finish(&app, generation, result));
    };
    match runtime {
        Some(rt) => {
            rt.spawn_blocking(job);
        }
        // Chế độ chụp màn hình: không có runtime, giải mã luôn
        None => job(),
    }
}

fn finish(app: &AppWindow, generation: u64, result: Result<Slide, String>) {
    let current = STATE.with_borrow_mut(|s| {
        if s.generation == generation {
            s.loading = false;
            true
        } else {
            false
        }
    });
    if !current {
        return; // kết quả của danh sách ảnh cũ
    }
    match result {
        Ok(slide) => show(app, slide),
        Err(e) => eprintln!("Không hiện được ảnh: {e}"),
    }
}

/// Đặt ảnh vào khung đang ẩn rồi đổi khung: Slint tự làm hiệu ứng mờ dần.
pub fn show(app: &AppWindow, slide: Slide) {
    let image = Image::from_rgb8(slide.buffer);
    app.set_glass_bright(slide.bright);
    if app.get_show_a() {
        app.set_slide_b(image);
        app.set_show_a(false);
    } else {
        app.set_slide_a(image);
        app.set_show_a(true);
    }
    app.set_has_slides(true);
}
