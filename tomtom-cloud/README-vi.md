# tomtom-cloud: trang quản trị và API trên Cloudflare

[English](README.md) | **Tiếng Việt**

Một Cloudflare Worker duy nhất làm hai việc:

- **Trang quản trị** (`/`): thêm, sửa, xoá sự kiện; tải ảnh lên, bật, tắt, xoá ảnh. Dùng được trên điện thoại.
  Cloudflare Access bảo vệ trang này: chỉ những email bạn cho phép mới đăng nhập được.
- **API cho màn hình lịch** (`/api/*`): Pi hỏi số phiên bản dữ liệu mỗi 30 giây; số đổi thì Pi tải lại
  sự kiện và ảnh. Mọi lời gọi phải kèm khoá thiết bị (`DEVICE_TOKEN`).

| Sự kiện | Ảnh trình chiếu |
|---|---|
| ![Trang quản trị: thêm sự kiện và xem các sự kiện sắp tới](../docs/img/admin-events.png) | ![Trang quản trị: tải ảnh lên, bật và tắt ảnh](../docs/img/admin-photos.png) |

Dữ liệu nằm ở **D1** (bảng `events`, `photos`, xem [`schema.sql`](schema.sql)), còn ảnh nằm ở **R2**.

Tài liệu chi tiết (HTML): [doc/index.html](doc/index.html).

Mỗi sự kiện là ngày dương lịch hoặc ngày âm lịch, có thể lặp lại hằng năm:

| Ví dụ | Cách nhập trên trang quản trị |
|---|---|
| Sinh nhật bố 20/12 | Dương lịch, 20/12/1962, lặp lại hằng năm |
| Giỗ ông nội 8/11 âm | Âm lịch, ngày 8 tháng 11, lặp lại hằng năm |
| Tất niên 23 tháng Chạp năm nay | Âm lịch, ngày 23 tháng Chạp, năm 2026 |
| Họp lớp 28/12/2026 | Dương lịch, 28/12/2026 |

Màn hình và trang quản trị tự tính ngày dương của lần diễn ra tiếp theo.
Ngày 30 âm mà năm đó tháng thiếu thì lấy ngày 29.

Cách lưu ảnh trong R2:

```
photos/<uuid>/original     ảnh gốc, giữ nguyên để lưu trữ
photos/<uuid>/display.jpg  bản ~1600px do trình duyệt tạo lúc tải lên, Pi tải bản này
photos/<uuid>/thumb.jpg    ảnh nhỏ cho trang quản trị
```

Với lịch gia đình, mọi thứ nằm trong gói miễn phí của Workers, D1, R2 (dưới 10 GB) và Access.
Khoản phải trả duy nhất là tên miền.

## Cài đặt lần đầu

Cần Node.js 20+ và một tên miền đã quản lý DNS trên Cloudflare.

```powershell
cd tomtom-cloud
npm install
npx wrangler login
npx wrangler d1 create tomtom              # chép database_id in ra vào wrangler.toml
npx wrangler r2 bucket create tomtom-photos
npm run db:init:remote                     # tạo bảng trên D1
```

Trong `wrangler.toml`, bỏ dấu `#` ở dòng `routes` và đặt tên miền con, ví dụ `lich.example.com`.

Tạo khoá thiết bị (một chuỗi ngẫu nhiên dài) rồi lưu vào Worker. Lệnh sẽ hỏi giá trị, bạn tự dán vào:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(32))"
npx wrangler secret put DEVICE_TOKEN
```

Giữ chuỗi này để điền vào `.env` trên Pi. Sau đó triển khai:

```powershell
npm run deploy
```

## Cloudflare Access (bắt buộc cho trang quản trị)

Chưa cấu hình Access thì Worker từ chối mọi người, kể cả bạn. Trong Cloudflare dashboard, mục **Zero Trust**:

1. **Access → Applications → Add an application → Self-hosted**
   - Domain: `lich.example.com`
   - Policy: *Allow*, quy tắc *Emails*, điền email của bạn và người nhà.
   - Lưu lại, rồi mở application và chép **Application Audience (AUD) Tag**.
2. Thêm một application thứ hai cho API của Pi:
   - Domain `lich.example.com`, path `api`.
   - Policy: *Bypass*, *Everyone*.

   Pi không đăng nhập được Access. Đường `/api/*` đã được Worker bảo vệ bằng `DEVICE_TOKEN`.
3. Tên nhóm (team domain) xem ở **Settings → Custom Pages** (dạng `ten-nhom.cloudflareaccess.com`).

Điền vào `wrangler.toml` rồi chạy lại `npm run deploy`:

```toml
ACCESS_TEAM_DOMAIN = "https://ten-nhom.cloudflareaccess.com"
ACCESS_AUD = "<AUD tag>"
```

Worker tự kiểm tra chữ ký JWT mà Access gửi kèm. Ai gọi thẳng Worker mà không qua Access sẽ không vào được.

## Chạy thử trên máy

```powershell
npm run db:init:local
npm run dev                    # http://127.0.0.1:8787
```

Tạo file `.dev.vars` (đã có trong `.gitignore`):

```
DEV_SKIP_ACCESS=1
DEVICE_TOKEN=<chuỗi bất kỳ để thử, ít nhất 16 ký tự>
```

`DEV_SKIP_ACCESS` chỉ có tác dụng khi địa chỉ là `localhost` / `127.0.0.1`.
Cho app trên PC dùng Worker này:

```powershell
$env:TOMTOM_API_URL = "http://127.0.0.1:8787"; $env:TOMTOM_DEVICE_TOKEN = "<chuỗi ở trên>"; cargo run
```

Chạy test (D1 và R2 giả lập, không đụng dữ liệu thật):

```powershell
npm test
```

## Sao lưu

- **Sự kiện (D1):** D1 có Time Travel, cho khôi phục về một thời điểm trước đó. Gói miễn phí giữ lịch sử
  khoảng 7 ngày. Nên định kỳ xuất ra file:
  `npx wrangler d1 export tomtom --remote --output backup-events.sql`
- **Ảnh (R2):** R2 chỉ có một bản. Cache trên Pi là ảnh đã thu nhỏ, không dùng để khôi phục được.
  Nên định kỳ chép bucket về máy hoặc ổ cứng ngoài bằng [rclone](https://rclone.org/) (`rclone sync`).
  Cần tạo một R2 API token chỉ có quyền đọc; bạn tự tạo và giữ token đó.

## Giới hạn hiện tại

- Mỗi ảnh tối đa 50 MB. Trình duyệt phải đọc được ảnh để tạo bản hiển thị cho Pi, không thì ảnh bị từ chối
  (ví dụ HEIC trên Chrome). Khi đó hãy xuất ảnh ra JPEG rồi tải lại.
- Không chọn được tháng nhuận cho sự kiện âm lịch: giỗ luôn tính theo tháng thường.
