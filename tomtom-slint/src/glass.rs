// Khung ảnh hoàn chỉnh cho cột trái: ảnh đã cắt vừa khung, có sẵn tấm kính dưới đồng hồ.
//
// Kính được vẽ thẳng vào ảnh, một lần cho mỗi ảnh, ở thread nền. Khung đồng hồ đứng yên nên
// không cần tính lại mỗi lần vẽ: GPU chỉ vẽ một ảnh như khi không có kính.

use image::imageops::{self, FilterType};
use image::{DynamicImage, Rgb, RgbImage};
use slint::{Rgb8Pixel, SharedPixelBuffer};

/// Khung ảnh ở 1920x1080: (1920 - 2*16 - 20) * 5/12 x (1080 - 2*16).
const W: u32 = 778;
const H: u32 = 1048;
/// Tấm kính; phải khớp với `glass` trong PhotoPanel (ui/app.slint).
const X: u32 = 28;
const Y: u32 = 820;
const GW: u32 = 722;
const GH: u32 = 200;
const RADIUS: f32 = 60.0;

/// Bề rộng viền kính bẻ cong ảnh phía sau.
const RIM: f32 = 44.0;
/// Phần nền mờ được tính ở 1/2 kích thước cho nhẹ.
const SCALE: u32 = 2;
/// Màu chữ trên kính; phải khớp với ui/app.slint.
const DARK_TEXT: [f32; 3] = [27.0, 36.0, 32.0];
const LIGHT_TEXT: [f32; 3] = [255.0; 3];
/// Mức WCAG cho chữ lớn. Thấp hơn thì kính trong hơn nhưng khó đọc giờ.
const MIN_CONTRAST: f32 = 3.0;

#[derive(Clone, Copy)]
pub struct Frame {
    /// Thấy trọn ảnh (chừa nền hai bên) thay vì phủ kín khung.
    pub contain: bool,
    pub background: [u8; 3],
}

pub struct Slide {
    pub buffer: SharedPixelBuffer<Rgb8Pixel>,
    /// Kính sáng: chữ đồng hồ phải tối.
    pub bright: bool,
}

pub fn compose(photo: &DynamicImage, frame: Frame) -> Slide {
    let mut img = if frame.contain {
        let fitted = photo.resize(W, H, FilterType::Triangle).to_rgb8();
        let mut img = RgbImage::from_pixel(W, H, Rgb(frame.background));
        imageops::overlay(&mut img, &fitted, ((W - fitted.width()) / 2).into(), ((H - fitted.height()) / 2).into());
        img
    } else {
        photo.resize_to_fill(W, H, FilterType::Triangle).to_rgb8()
    };
    let bright = draw_glass(&mut img);
    Slide { buffer: SharedPixelBuffer::clone_from_slice(img.as_raw(), W, H), bright }
}

fn draw_glass(img: &mut RgbImage) -> bool {
    let behind = imageops::crop_imm(img, X, Y, GW, GH).to_image();
    let small = imageops::resize(&behind, GW / SCALE, GH / SCALE, FilterType::Triangle);
    let small = imageops::blur(&small, 1.5);
    let (tint, amount) = tint(&small);

    let half = (GW as f32 / 2.0, GH as f32 / 2.0);
    let shadow = 30;
    for y in Y - shadow..(Y + GH + shadow).min(H) {
        for x in X.saturating_sub(shadow)..(X + GW + shadow).min(W) {
            // Toạ độ tính từ tâm kính
            let p = (x as f32 + 0.5 - X as f32 - half.0, y as f32 + 0.5 - Y as f32 - half.1);
            let (d, n) = edge(p, half);
            let px = img.get_pixel_mut(x, y);

            // Bóng đổ nhẹ, lệch xuống dưới
            let s = (1.0 - edge((p.0, p.1 - 8.0), half).0.max(0.0) / 22.0).clamp(0.0, 1.0);
            let outside = px.0.map(|c| c as f32 * (1.0 - 0.22 * s * s));

            let cover = (0.5 - d).clamp(0.0, 1.0);
            let mut c = outside;
            if cover > 0.0 {
                // Viền cong như thấu kính: càng sát mép càng lấy ảnh ở sâu phía trong
                let t = 1.0 - (-d / RIM).clamp(0.0, 1.0);
                let bend = RIM * 1.7 * (1.0 - (1.0 - t * t).sqrt());
                let glass = sample(&small, p.0 - n.0 * bend + half.0, p.1 - n.1 * bend + half.1);
                // Ánh sáng từ góc trên trái: mép trên trái sáng rõ, mép dưới phải sáng nhẹ
                let facing = -(n.0 * 0.5 + n.1 * 0.866);
                let light = if facing > 0.0 { 0.25 + 0.6 * facing } else { 0.15 - 0.3 * facing };
                let line = (1.0 - (d + 1.5).abs() / 1.5).clamp(0.0, 1.0);
                let glow = (1.0 + d / 16.0).clamp(0.0, 1.0).powi(2) * 0.22;
                let shine = light * (line + glow).min(1.0);
                for i in 0..3 {
                    let v = glass[i] + (tint - glass[i]) * amount;
                    let v = v + (255.0 - v) * shine;
                    c[i] = outside[i] + (v - outside[i]) * cover;
                }
            }
            *px = Rgb(c.map(|v| v.round() as u8));
        }
    }
    tint > 0.0
}

/// Phủ trắng khi nền sáng (chữ tối), phủ đen khi nền tối (chữ trắng), vừa đủ để chữ rõ trên mọi ảnh.
fn tint(small: &RgbImage) -> (f32, f32) {
    let count = (small.width() * small.height()) as f32;
    let mean = small.pixels().map(|p| luminance(p.0.map(f32::from))).sum::<f32>() / count;
    let (tint, text) = if mean > 0.3 { (255.0, DARK_TEXT) } else { (0.0, LIGHT_TEXT) };
    let readable = |a: f32| {
        small.pixels().all(|p| contrast(p.0.map(|c| c as f32 + (tint - c as f32) * a), text) >= MIN_CONTRAST)
    };
    let amount = (0..20).map(|i| i as f32 * 0.05).find(|a| readable(*a)).unwrap_or(1.0);
    (tint, amount)
}

/// Khoảng cách tới mép hình chữ nhật bo góc (âm là ở trong) và hướng ra ngoài.
fn edge(p: (f32, f32), half: (f32, f32)) -> (f32, (f32, f32)) {
    let q = (p.0.abs() - half.0 + RADIUS, p.1.abs() - half.1 + RADIUS);
    let (d, n) = if q.0 > 0.0 && q.1 > 0.0 {
        let len = q.0.hypot(q.1);
        (len, (q.0 / len, q.1 / len))
    } else if q.0 > q.1 {
        (q.0, (1.0, 0.0))
    } else {
        (q.1, (0.0, 1.0))
    };
    (d - RADIUS, (n.0 * p.0.signum(), n.1 * p.1.signum()))
}

/// Lấy màu nền mờ tại toạ độ trong tấm kính, nội suy giữa 4 điểm gần nhất.
fn sample(small: &RgbImage, x: f32, y: f32) -> [f32; 3] {
    let at = |v: f32, len: u32| (v / SCALE as f32 - 0.5).clamp(0.0, len as f32 - 1.001);
    let (x, y) = (at(x, small.width()), at(y, small.height()));
    let (x0, y0, fx, fy) = (x as u32, y as u32, x.fract(), y.fract());
    let px = |dx, dy| small.get_pixel(x0 + dx, y0 + dy).0;
    let (a, b, c, d) = (px(0, 0), px(1, 0), px(0, 1), px(1, 1));
    std::array::from_fn(|i| {
        let mix = |a: u8, b: u8| a as f32 + (b as f32 - a as f32) * fx;
        let (top, bottom) = (mix(a[i], b[i]), mix(c[i], d[i]));
        top + (bottom - top) * fy
    })
}

/// Độ sáng và tương phản theo WCAG.
fn luminance(c: [f32; 3]) -> f32 {
    let [r, g, b] = c.map(|v| {
        let v = v / 255.0;
        if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    });
    0.2126 * r + 0.7152 * g + 0.0722 * b
}

fn contrast(a: [f32; 3], b: [f32; 3]) -> f32 {
    let (a, b) = (luminance(a), luminance(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clock_is_readable_on_any_photo() {
        let stripes = RgbImage::from_fn(900, 1200, |x, _| if x / 90 % 2 == 0 { Rgb([255, 255, 255]) } else { Rgb([0, 0, 0]) });
        let photos = [[255, 255, 255], [0, 0, 0], [128, 128, 128], [255, 220, 0], [20, 40, 200]]
            .map(|c| RgbImage::from_pixel(1300, 900, Rgb(c)))
            .into_iter()
            .chain([stripes]);
        for (i, photo) in photos.enumerate() {
            for contain in [false, true] {
                let slide = compose(&photo.clone().into(), Frame { contain, background: [244, 241, 234] });
                let text = if slide.bright { DARK_TEXT } else { LIGHT_TEXT };
                assert_eq!((slide.buffer.width(), slide.buffer.height()), (W, H));
                // Vùng có chữ: bỏ viền kính
                for y in Y + 36..Y + GH - 36 {
                    for x in X + 36..X + GW - 36 {
                        let p = slide.buffer.as_slice()[(y * W + x) as usize];
                        let c = contrast([p.r, p.g, p.b].map(f32::from), text);
                        assert!(c >= MIN_CONTRAST - 0.1, "ảnh {i}, contain {contain}: tương phản {c} tại {x},{y}");
                    }
                }
            }
        }
    }
}
