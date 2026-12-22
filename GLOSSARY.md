# tomtom

Lịch thông minh treo tường: một màn hình hiện ngày giờ, âm lịch, sự kiện sắp tới và ảnh trình chiếu của gia đình, quản lý qua một trang web.

## Người và nơi dùng

**Màn hình lịch**:
Thiết bị treo tường hiện lịch, **sự kiện sắp tới** và **trình chiếu**. Chỉ xem, không sửa dữ liệu ở đây.
_Avoid_: kiosk, Pi, client

**Trang quản trị**:
Trang web nơi **người quản trị** thêm, sửa, xoá **sự kiện** và **ảnh**.
_Avoid_: admin, dashboard

**Người quản trị**:
Người được phép vào **trang quản trị**.
_Avoid_: user, tài khoản

## Sự kiện

**Sự kiện**:
Một dịp cần nhớ, có tên và gắn với đúng một ngày: **ngày dương** hoặc **ngày âm**, không bao giờ cả hai.
_Avoid_: lịch hẹn, nhắc nhở

**Sự kiện một lần**:
**Sự kiện** chỉ diễn ra đúng một ngày. Nếu theo **ngày âm** thì thuộc một **năm âm** cụ thể.

**Sự kiện hằng năm**:
**Sự kiện** lặp lại mỗi năm vào cùng ngày và tháng của loại lịch đã chọn.
_Avoid_: định kỳ, recurring

**Lần tới**:
**Ngày dương** gần nhất, tính từ hôm nay, mà **sự kiện** diễn ra. **Sự kiện một lần** đã diễn ra thì không còn lần tới.
_Avoid_: ngày kế tiếp, lần diễn ra tiếp theo

**Sự kiện sắp tới**:
**Sự kiện** còn **lần tới**, kể cả khi đó là hôm nay.

**Sự kiện đã qua**:
**Sự kiện một lần** không còn **lần tới**.
_Avoid_: hết hạn

## Lịch

**Ngày dương**:
Ngày theo dương lịch, tính theo giờ Việt Nam.
_Avoid_: ngày thường, ngày tây

**Ngày âm**:
Ngày theo âm lịch Việt Nam, gồm ngày và tháng âm. **Sự kiện** theo ngày âm luôn tính vào **tháng thường**.
_Avoid_: ngày ta

**Năm âm**:
Năm theo âm lịch, bắt đầu từ mùng 1 tháng Giêng, nên những ngày cuối năm âm thường rơi vào năm dương sau.

**Tháng nhuận**:
Tháng âm được chèn thêm, mang cùng số với tháng ngay trước nó.

**Tháng thường**:
Tháng âm không phải **tháng nhuận**.

**Tháng thiếu**:
Tháng âm chỉ có 29 ngày. **Sự kiện** ngày 30 rơi vào tháng thiếu thì diễn ra ngày 29.

**Nhãn ngày lễ**:
Tên gọi hiện kèm một **ngày âm** đặc biệt, ví dụ "Tết Trung Thu". Không phải là **sự kiện**.
_Avoid_: ngày lễ, tag

## Ảnh

**Ảnh**:
Một tấm hình **người quản trị** tải lên để **trình chiếu**, gồm **ảnh gốc** và có thể có thêm **bản hiển thị** và **ảnh nhỏ**.
_Avoid_: hình, media, file

**Ảnh gốc**:
Đúng file **người quản trị** đã chọn, giữ nguyên để lưu trữ.
_Avoid_: original

**Bản hiển thị**:
Bản thu nhỏ của **ảnh gốc** dành cho **màn hình lịch**.
_Avoid_: display, bản resize

**Ảnh nhỏ**:
Bản thu nhỏ của **ảnh gốc** để xem trong danh sách trên **trang quản trị**.
_Avoid_: thumbnail, bản thu nhỏ

**Ảnh chưa xong**:
**Ảnh** chưa có **bản hiển thị**, nên không bật được. Nằm lại trong danh sách đến khi **người quản trị** xoá.
_Avoid_: ảnh lỗi, ảnh nháp

**Ảnh đang bật**:
**Ảnh** được đưa vào **trình chiếu**.
_Avoid_: active

**Ảnh đã tắt**:
**Ảnh** đủ điều kiện **trình chiếu** nhưng **người quản trị** không cho hiện.
_Avoid_: ẩn, đã xoá

**Trình chiếu**:
Việc **màn hình lịch** lần lượt hiện các **ảnh đang bật**.
_Avoid_: slideshow
