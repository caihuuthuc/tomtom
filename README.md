# tomtom: A Smart Calendar application written in Rust and Slint

Lịch thông minh treo tường cho Raspberry Pi Zero 2 W: ảnh trình chiếu, đồng hồ, dương lịch,
âm lịch và các sự kiện sắp tới (sinh nhật, giỗ theo âm lịch, lặp lại hằng năm).

- [tomtom-slint/](tomtom-slint/README.md): ứng dụng chạy trên Pi (Rust + Slint), build và cài đặt.
- [tomtom-cloud/](tomtom-cloud/README.md): trang quản trị và API trên Cloudflare Workers
  (D1 lưu sự kiện, R2 lưu ảnh). Thêm, sửa sự kiện và ảnh từ điện thoại; màn hình tự cập nhật.

```
 Điện thoại / máy tính ──► Cloudflare Access ──► Worker (tomtom-cloud) ──► D1 + R2
                                                     ▲
 Raspberry Pi (tomtom-slint) ── hỏi mỗi 30 giây ─────┘
```

## Tài liệu

Tài liệu HTML, mở thẳng bằng trình duyệt:

- [tomtom-cloud/doc/index.html](tomtom-cloud/doc/index.html): kiến trúc, dữ liệu, API, bảo mật và kiểm tra dữ liệu, âm lịch, mã nguồn.
- [tomtom-slint/doc/index.html](tomtom-slint/doc/index.html): kiến trúc, cấu hình, ảnh và cache, giao diện, mã nguồn, cài lên Pi.
- [docs/lap-lai-va-am-lich.html](docs/lap-lai-va-am-lich.html): sự kiện lặp lại và âm lịch.

## Chạy thử trên máy

Mỗi dòng chạy trong một cửa sổ terminal riêng, bắt đầu từ thư mục gốc:

```powershell
cd tomtom-cloud; npm install; npm run db:init:local; npm run dev   # trang quản trị: http://127.0.0.1:8787
cd tomtom-slint; cargo run                                          # màn hình lịch (cấu hình trong .env)
cd tomtom-slint; cargo run -- --demo                                # màn hình lịch với dữ liệu mẫu
```

## TODO:

### Bản đầu: Raspberry Pi Zero 2 W, chỉ có ảnh

- [x] Bật bộ vẽ GPU (OpenGL ES 2.0, femtovg) của Slint.
- [ ] Đo trên máy thật, so GPU với CPU (cách đo: tomtom-slint/README.md, mục "Bộ vẽ"), rồi chạy liên tục vài ngày, xem RAM, CPU, nhiệt độ.
- [ ] GPU không đủ mượt thì đặt `TOMTOM_FADE_MS=0` để bỏ hiệu ứng mờ dần.

### Bản sau: Raspberry Pi 4, thêm video

Pi 4 (2 GB là đủ) để phát video: giải mã phần cứng cả H.264 và HEVC (video iPhone),
GPU đủ mạnh để Slint vẽ bằng OpenGL.

- [ ] Phần cứng: nguồn USB-C 5V 3A, cáp micro-HDMI, vỏ tản nhiệt nhôm (không dùng quạt cho đỡ ồn).
- [ ] Build vẫn là aarch64 (`cross build … --features kiosk`), `tomtom.service` giữ nguyên; chạy thử trên Pi 4.

### Phát video

1. [ ] **Bản thử trên Pi 4 (làm trước):** phát một file H.264 và một file HEVC vào khung ảnh, đo khung/giây, CPU, RAM, nhiệt độ.
   Kiểm tra GStreamer trên Raspberry Pi OS có dùng được bộ giải mã HEVC phần cứng không; nếu không, thử thư viện FFmpeg bản của Raspberry Pi.
2. [ ] **Bộ vẽ GPU:** kiểm tra lại toàn bộ giao diện và hiệu ứng trên Pi 4 (bộ vẽ đã bật từ bản Zero 2 W).
3. [ ] **Máy chủ (tomtom-cloud):**
   - nhận MP4/MOV (H.264 hoặc HEVC), không chuyển định dạng, chỉ kiểm tra: loại file thật, độ dài ≤ 60 giây, dung lượng ≤ 100 MB;
   - lưu loại `video` và thời lượng trong D1 (thêm cột cho bảng `photos` hoặc tạo bảng `media`), file trong R2;
   - trình duyệt lấy ảnh bìa (khung đầu) làm ảnh nhỏ cho trang quản trị;
   - `/api/state` trả thêm loại và thời lượng;
   - giới hạn tổng dung lượng (R2 miễn phí 10 GB, chung với ảnh).
4. [ ] **Pi (tomtom-slint):**
   - giải mã phần cứng, thu nhỏ vừa khung 1340×1040, hiện trong `PhotoPanel`;
   - trình chiếu: video phát hết rồi mới chuyển, không theo `TOMTOM_SLIDE_SECONDS`; mất tiếng (chưa phát âm thanh);
   - cache video trên thẻ nhớ, có giới hạn tổng dung lượng, xoá video cũ khi đầy;
   - video lỗi thì bỏ qua, chuyển sang mục kế tiếp.
5. [ ] Cập nhật tài liệu (doc của cả hai dự án).

Còn để ngỏ: có phát tiếng không, độ dài tối đa, giới hạn tổng dung lượng video.
