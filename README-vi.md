# tomtom

[English](README.md) | **Tiếng Việt**

Lịch thông minh treo tường cho gia đình, chạy trên Raspberry Pi Zero 2 W. Màn hình hiện giờ, ngày dương,
ngày âm, các sự kiện sắp tới và ảnh trình chiếu. Sự kiện và ảnh được quản lý từ điện thoại qua một trang web riêng.

![Màn hình lịch với dữ liệu mẫu](docs/img/screen.png)

## Tính năng

- **Hai loại lịch:** sự kiện theo ngày dương hoặc ngày âm (giỗ, sinh nhật âm), một lần hoặc lặp lại hằng năm.
- **Đếm ngược:** sự kiện tiếp theo hiện lớn kèm số ngày còn lại, bên dưới là các sự kiện trong một tháng tới.
- **Nhãn "Mới":** đánh dấu sự kiện được thêm hôm nay hoặc hôm qua.
- **Lịch Việt Nam:** Chủ Nhật thì ngày dương màu đỏ, ba ngày Tết thì ngày âm màu đỏ, có nhãn cho các ngày âm đặc biệt như Tết Trung Thu.
- **Trình chiếu ảnh:** đồng hồ nằm trên một tấm kính trong suốt ở dưới ảnh.
- **Chịu được mất mạng:** màn hình vẫn hiện sự kiện và ảnh đã tải, rồi tự kết nối lại.

## Hình ảnh

Mọi ảnh chụp đều dùng dữ liệu mẫu.

| Chủ Nhật | Mùng 1 Tết | Bảng màu `heritage` |
|---|---|---|
| ![Màn hình lịch vào Chủ Nhật, ngày dương màu đỏ](docs/img/screen-sunday.png) | ![Màn hình lịch mùng 1 Tết, ngày âm màu đỏ](docs/img/screen-tet.png) | ![Màn hình lịch với bảng màu heritage](docs/img/screen-heritage.png) |

Trang quản trị trên điện thoại:

| Sự kiện | Ảnh trình chiếu |
|---|---|
| ![Trang quản trị: thêm sự kiện và xem các sự kiện sắp tới](docs/img/admin-events.png) | ![Trang quản trị: tải ảnh lên, bật và tắt ảnh](docs/img/admin-photos.png) |

## Cách hoạt động

```
 Điện thoại / máy tính ──► Cloudflare Access ──► Worker (tomtom-cloud) ──► D1 + R2
                                                     ▲
 Raspberry Pi (tomtom-slint) ── hỏi mỗi 30 giây ─────┘
```

| Thư mục | Nội dung |
|---|---|
| [tomtom-slint/](tomtom-slint/README-vi.md) | Ứng dụng màn hình, viết bằng Rust và Slint. Vẽ thẳng ra màn hình bằng GPU, không cần trình duyệt hay môi trường desktop. |
| [tomtom-cloud/](tomtom-cloud/README-vi.md) | Trang quản trị và API trên Cloudflare Workers. Sự kiện lưu ở D1, ảnh lưu ở R2. |

Khi bạn sửa dữ liệu trên trang quản trị, màn hình đổi theo sau khoảng nửa phút.

## Chạy thử trên máy

### Chỉ xem màn hình, với dữ liệu mẫu

Cần Rust bản stable mới. Không cần mạng hay tài khoản Cloudflare.

```powershell
cd tomtom-slint
cargo run -- --demo
```

Dùng `--demo-upcoming` để xem sự kiện tiếp theo còn 3 ngày.

### Cả hệ thống

Cần thêm Node.js 20 trở lên.

1. Tạo file `tomtom-cloud/.dev.vars`. Khoá thiết bị là một chuỗi bất kỳ, dài ít nhất 16 ký tự, không có khoảng trắng:

   ```
   DEV_SKIP_ACCESS=1
   DEVICE_TOKEN=<khoá thử>
   ```

2. Chạy Worker, rồi mở trang quản trị ở <http://127.0.0.1:8787>:

   ```powershell
   cd tomtom-cloud
   npm install
   npm run db:init:local
   npm run dev
   ```

3. Tạo file `tomtom-slint/.env` với cùng khoá đó:

   ```
   TOMTOM_API_URL=http://127.0.0.1:8787
   TOMTOM_DEVICE_TOKEN=<khoá thử>
   ```

4. Chạy màn hình trong một cửa sổ terminal khác:

   ```powershell
   cd tomtom-slint
   cargo run
   ```

### Chạy test

```powershell
cd tomtom-cloud; npm test
cd tomtom-slint; cargo test
```

Mỗi dòng bắt đầu từ thư mục gốc.

## Cài đặt thật

1. **Máy chủ:** tạo D1, R2, khoá thiết bị và Cloudflare Access, rồi deploy Worker. Cần một tên miền có DNS trên Cloudflare.
   Xem [tomtom-cloud/README-vi.md](tomtom-cloud/README-vi.md).
2. **Màn hình:** biên dịch chéo cho arm64, chép lên Pi và bật dịch vụ systemd.
   Xem [tomtom-slint/README-vi.md](tomtom-slint/README-vi.md).

Không đưa `.env` và `.dev.vars` lên Git: hai file này chứa khoá thiết bị.

## Tài liệu

Tài liệu HTML, tải về rồi mở bằng trình duyệt:

- [tomtom-slint/doc/index.html](tomtom-slint/doc/index.html): kiến trúc, cấu hình, ảnh và cache, giao diện, mã nguồn, cài lên Pi.
- [tomtom-cloud/doc/index.html](tomtom-cloud/doc/index.html): kiến trúc, dữ liệu, API, bảo mật, âm lịch, mã nguồn.
- [docs/lap-lai-va-am-lich.html](docs/lap-lai-va-am-lich.html): sự kiện lặp lại và âm lịch.
- [GLOSSARY.md](GLOSSARY.md): các thuật ngữ dùng trong dự án.

## Kế hoạch

### Bản đầu: Raspberry Pi Zero 2 W, chỉ có ảnh

- [x] Vẽ bằng GPU (OpenGL ES 2.0, bộ vẽ femtovg của Slint).
- [ ] Đo trên máy thật, so GPU với CPU (cách đo ở [tomtom-slint/README-vi.md](tomtom-slint/README-vi.md), mục "Bộ vẽ"). Sau đó chạy liên tục vài ngày, theo dõi RAM, CPU và nhiệt độ.
- [ ] Nếu GPU không đủ mượt, đặt `TOMTOM_FADE_MS=0` để bỏ hiệu ứng mờ dần.

### Bản sau: Raspberry Pi 4, thêm video

Pi 4 (2 GB là đủ) giải mã được H.264 và HEVC (video iPhone) bằng phần cứng.

- [ ] **Phần cứng:** nguồn USB-C 5V 3A, cáp micro-HDMI, vỏ tản nhiệt nhôm không quạt.
- [ ] **Build:** vẫn là aarch64 với `--features kiosk` và cùng file `tomtom.service`; chạy thử trên Pi 4.
- [ ] **Bản thử, làm trước:** phát một file H.264 và một file HEVC trong khung ảnh, đo khung/giây, CPU, RAM và nhiệt độ.
  Kiểm tra GStreamer trên Raspberry Pi OS có dùng được bộ giải mã HEVC phần cứng không; nếu không, thử FFmpeg bản của Raspberry Pi.
- [ ] **Giao diện:** kiểm tra lại toàn bộ giao diện và hiệu ứng trên Pi 4.
- [ ] **Máy chủ:**
  - nhận MP4 và MOV (H.264 hoặc HEVC), không chuyển định dạng; kiểm tra loại file thật, độ dài tối đa 60 giây, dung lượng tối đa 100 MB;
  - lưu loại và thời lượng trong D1 (thêm cột cho `photos` hoặc tạo bảng `media`), lưu file trong R2;
  - trình duyệt lấy khung hình đầu làm ảnh nhỏ;
  - `/api/state` trả thêm loại và thời lượng;
  - giới hạn tổng dung lượng (R2 miễn phí 10 GB, dùng chung với ảnh).
- [ ] **Màn hình:**
  - giải mã bằng phần cứng, thu nhỏ vừa khung ảnh 778×1048;
  - phát hết video rồi mới chuyển, không theo `TOMTOM_SLIDE_SECONDS`, chưa phát tiếng;
  - cache video trên thẻ nhớ có giới hạn dung lượng, xoá video cũ khi đầy;
  - bỏ qua video lỗi và chuyển sang mục kế tiếp.
- [ ] **Tài liệu:** cập nhật tài liệu của cả hai dự án.

Còn để ngỏ: có phát tiếng không, độ dài tối đa và giới hạn tổng dung lượng video.
