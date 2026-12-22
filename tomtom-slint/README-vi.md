# tomtom-slint: Lịch thông minh cho Raspberry Pi Zero 2 W

[English](README.md) | **Tiếng Việt**

Ứng dụng viết bằng Rust và Slint (trước đây là bản Tauri/WebView). Nó vẽ thẳng ra màn hình qua DRM/KMS
bằng GPU (OpenGL ES 2.0), không cần X11, Wayland hay trình duyệt.
Giao diện kiểu lịch bloc: bên trái là ảnh và đồng hồ, bên phải là tờ lịch và các sự kiện.

Dữ liệu (sự kiện, ảnh) lấy từ Cloudflare Worker trong [`../tomtom-cloud`](../tomtom-cloud/README-vi.md).
Pi hỏi Worker mỗi 30 giây; sửa trên trang quản trị thì tối đa khoảng nửa phút sau màn hình đổi theo.

Tài liệu chi tiết (HTML): [doc/index.html](doc/index.html).

![Màn hình lịch với dữ liệu mẫu](../docs/img/screen.png)

## Chạy thử trên PC

```powershell
cargo run -- --demo                        # dữ liệu mẫu, không cần mạng
cargo run -- --demo-upcoming               # như --demo, nhưng sự kiện tiếp theo còn 3 ngày
cargo run                                  # dùng TOMTOM_API_URL / TOMTOM_DEVICE_TOKEN trong .env
cargo run -- --demo --snapshot shot.png    # vẽ một khung 1920x1080 ra PNG
```

## Cấu hình (.env hoặc biến môi trường)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `TOMTOM_API_URL` | (bắt buộc) | Địa chỉ Worker, ví dụ `https://lich.example.com` |
| `TOMTOM_DEVICE_TOKEN` | (bắt buộc) | Khoá thiết bị, giống `DEVICE_TOKEN` đã đặt cho Worker |
| `TOMTOM_POLL_SECONDS` | `30` | Bao lâu hỏi Worker một lần (tối thiểu 5) |
| `TOMTOM_THEME` | `warm` | `warm` (xanh lá) hoặc `heritage` (xanh chàm, nền kem). Chủ Nhật thì ngày dương màu đỏ, ba ngày Tết thì ngày âm màu đỏ |
| `TOMTOM_PHOTO_FIT` | `cover` | `cover` phủ kín khung (cắt bớt ảnh), `contain` hiện trọn ảnh |
| `TOMTOM_SLIDE_SECONDS` | `15` | Thời gian mỗi ảnh |
| `TOMTOM_FADE_MS` | `1500` | Thời gian mờ dần khi đổi ảnh; `0` = đổi thẳng (đỡ tốn CPU nhất) |
| `TOMTOM_CACHE_DIR` | `~/.cache/tomtom/photos` | Thư mục cache ảnh đã thu nhỏ |
| `TOMTOM_FULLSCREEN` | | `1` = toàn màn hình (chỉ ở chế độ desktop) |

Mất mạng thì app không thoát: vẫn hiện sự kiện và ảnh đã có, báo ở góc ảnh và tự thử lại.
Sang ngày mới, số "Còn N ngày" được tính lại ngay cả khi không có mạng.
Ảnh tắt hoặc xoá trên trang quản trị sẽ bị xoá khỏi cache.

## Raspberry Pi Zero 2 W

Phần cứng: Pi Zero 2 W (512 MB RAM), nguồn micro-USB 5V 2,5A, cáp mini-HDMI tới màn 1920×1080.
Pi Zero và Zero W đời đầu không chạy được (chip 32-bit).

### Bộ vẽ

Mặc định app vẽ bằng GPU. Không khởi tạo được GPU thì Slint tự chuyển sang vẽ bằng CPU.
Dòng `Using FemtoVG OpenGL renderer` trong log nghĩa là đang dùng GPU. Chưa đo trên Pi thật; để so hai cách:

```bash
export SLINT_DEBUG_PERFORMANCE=refresh_lazy,console             # in số khung/giây
SLINT_BACKEND=linuxkms-femtovg  ./tomtom-slint --demo           # GPU
SLINT_BACKEND=linuxkms-software ./tomtom-slint --demo           # CPU
```

Khi vẽ bằng CPU trên máy này, đặt `TOMTOM_FADE_MS=0`: hiệu ứng mờ dần quá nặng.

### 1. Chuẩn bị Pi (Raspberry Pi OS Lite 64-bit)

```bash
sudo apt install libgbm1 libegl1 libgles2 libgl1-mesa-dri   # driver OpenGL
```

Font (Be Vietnam Pro, Noto Serif) đã nhúng trong app từ `ui/fonts/`, không cần cài.

### 2. Biên dịch chéo (trên Linux/WSL có Docker)

Biên dịch thẳng trên Pi được nhưng mất nhiều thời gian (Slint và các thư viện khá lớn), nên hãy biên dịch trên PC:

```bash
cargo install cross
cross build --release --target aarch64-unknown-linux-gnu --no-default-features --features kiosk
```

`Cross.toml` đã cài sẵn các thư viện arm64 mà backend linuxkms cần.

### 3. Cài lên Pi

```bash
ssh pi@<ip> 'mkdir -p /home/pi/tomtom'
scp target/aarch64-unknown-linux-gnu/release/tomtom-slint pi@<ip>:/home/pi/tomtom/
scp .env pi@<ip>:/home/pi/tomtom/          # chứa TOMTOM_API_URL, TOMTOM_DEVICE_TOKEN
scp tomtom.service pi@<ip>:/tmp/
ssh pi@<ip> 'sudo mv /tmp/tomtom.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now tomtom'
```

Xem log: `journalctl -u tomtom -f`. Xem giao diện qua SSH mà không cần nhìn màn hình:
`./tomtom-slint --snapshot /tmp/shot.png`.

## Khác với bản Tauri cũ

- Không còn PostgreSQL: dữ liệu ở Cloudflare D1 + R2, Pi lấy qua HTTPS và không cần mở cổng nào.

- Ảnh được xoay đúng chiều theo EXIF và thu nhỏ về tối đa 1340x1040 ngay khi cache.
  Trong RAM chỉ giữ 2 ảnh cùng lúc.
- Không đọc được ảnh AVIF (WebView đọc được). Hỗ trợ JPEG, PNG, WebP, GIF, BMP.
- "Hôm nay" luôn tính theo giờ Việt Nam, kể cả khi Pi để múi giờ UTC.
- Gọi tháng âm là "tháng Giêng", "tháng Chạp" và gắn nhãn ngày đặc biệt (`src/almanac.rs`).
- Có sự kiện lặp lại hằng năm và sự kiện theo âm lịch (giỗ, sinh nhật âm), xem `src/occurrence.rs`.
  Ngày 30 âm rơi vào tháng thiếu thì lấy ngày 29; tháng nhuận được bỏ qua (giỗ tính theo tháng thường).
