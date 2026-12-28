# Chính sách quyền riêng tư STP

*Cập nhật lần cuối: 28/12/2026*

STP (Share Training Points) là dự án cộng đồng độc lập dành cho sinh viên Trường Đại học Tôn Đức Thắng (TDTU) và **không phải là nền tảng chính thức hay đại diện của TDTU**. Chính sách này giải thích cách STP thu thập, bảo vệ, lưu trữ và xử lý dữ liệu cá nhân theo định hướng tuân thủ Nghị định 13/2023/NĐ-CP của Việt Nam về bảo vệ dữ liệu cá nhân.

## 1. Dữ liệu STP thu thập
- **Thông tin tài khoản:** họ tên hiển thị, username, địa chỉ Gmail, mã thành viên nội bộ (6 chữ số) và mã số sinh viên (chỉ lưu trong khu vực riêng tư `privateUsers`, **không hiển thị công khai**).
- **Nội dung cộng đồng:** bài viết diễn đàn, bình luận, tài liệu chia sẻ, báo cáo vi phạm, mục đã lưu và tệp ảnh bạn chủ động tải lên.
- **Cài đặt & tương tác:** ngôn ngữ, giao diện, tùy chọn thông báo, quyền hiển thị hồ sơ, quan hệ theo dõi/chặn.
- **Dữ liệu bảo mật & vận hành:** dấu băm một chiều (HMAC/SHA-256) của email/username/mã sinh viên để chống trùng lặp, nhật ký kiểm toán quản trị và bộ đếm giới hạn tần suất (rate limit) nhằm chống spam/DDoS.

## 2. Mật khẩu và thông tin trường
- Mật khẩu đăng nhập STP được quản lý hoàn toàn bởi **Firebase Authentication** và **không bao giờ lưu trong Firestore**.
- STP **không yêu cầu và không lưu mật khẩu cổng thông tin TDTU**.
- Token xác thực, mật khẩu và khóa bí mật không được ghi vào log ứng dụng.

## 3. Mục đích sử dụng & chia sẻ dữ liệu
- Dữ liệu chỉ được dùng để xác minh tài khoản, vận hành tính năng cộng đồng, bảo mật hệ thống, kiểm duyệt nội dung và hỗ trợ kỹ thuật.
- STP **không bán, cho thuê hoặc chia sẻ dữ liệu cá nhân cho mục đích quảng cáo bên thứ ba**.
- Hạ tầng vận hành sử dụng dịch vụ đám mây của Google/Firebase (xác thực, cơ sở dữ liệu, lưu trữ ảnh qua liên kết ký số ngắn hạn) và Cloudflare Turnstile (nếu bật chống bot).

## 4. Thời hạn lưu trữ
| Loại dữ liệu | Thời hạn lưu trữ |
| --- | --- |
| Hồ sơ tài khoản & nội dung do thành viên tạo | Trong suốt thời gian tài khoản còn hoạt động, hoặc cho đến khi thành viên tự xóa / yêu cầu xóa tài khoản. |
| Username cũ sau khi đổi tên | Tạm giữ **30 ngày** để chống mạo danh/chiếm đoạt trước khi giải phóng cho người dùng khác. |
| Bộ đếm giới hạn tốc độ & chống lạm dụng | Tự động hết hạn và dọn dẹp ngắn hạn (từ vài phút đến vài giờ sau cửa sổ kiểm tra). |
| Nhật ký kiểm toán (`auditLogs`) & báo cáo vi phạm | Lưu tối đa **90 ngày** phục vụ điều tra sự cố và đảm bảo an toàn cộng đồng. |
| Yêu cầu xóa tài khoản đã duyệt | Xử lý theo tác vụ định kỳ hàng ngày (thường hoàn tất trong **24–72 giờ** sau khi được duyệt); biên nhận ẩn danh (`accountDeletionReceipts`, không chứa email/tên/MSSV) được giữ lại để đối soát. |

## 5. Quyền của thành viên & quy trình xử lý yêu cầu dữ liệu
1. **Xem và cập nhật thông tin:** Bạn có thể chỉnh sửa tên hiển thị, username, tiểu sử, ảnh đại diện, cài đặt thông báo và quyền riêng tư hồ sơ (`Thành viên STP` hoặc `Chỉ mình tôi`) trực tiếp tại trang **Cài đặt (`/settings`)** và **Trang cá nhân**.
2. **Yêu cầu xóa tài khoản:** Mở **Cài đặt (`/settings`)** → mục **Xóa tài khoản** để gửi yêu cầu. Quản trị viên xem xét phê duyệt (thường trong vòng **48 giờ**); sau khi duyệt, tác vụ tự động chạy hàng ngày sẽ xóa hồ sơ cá nhân, dữ liệu riêng tư, tệp ảnh tải lên, tài khoản Firebase Auth, thu hồi các bản giữ chỗ thuộc sở hữu của bạn và ẩn danh hóa tác giả trên các bài/bình luận cần giữ để không làm gãy mạch thảo luận.
3. **Báo cáo & khiếu nại dữ liệu:** Sử dụng nút **Báo cáo** trên nội dung liên quan hoặc liên hệ **Quản trị viên hệ thống STP** qua mục hỗ trợ/phản hồi trong ứng dụng. Yêu cầu liên quan đến quyền dữ liệu cá nhân được phản hồi ban đầu trong vòng **72 giờ** làm việc.

## 6. Liên hệ & cập nhật chính sách
- **Đơn vị vận hành:** Ban quản trị dự án cộng đồng STP — Share Training Points (độc lập với TDTU).
- **Kênh liên hệ chính thức:** Quản trị viên STP qua hệ thống báo cáo trong ứng dụng (cung cấp kèm Mã thành viên 6 chữ số nếu cần tra cứu tài khoản, **không gửi mật khẩu hoặc OTP**).
- Khi chính sách có thay đổi quan trọng, phiên bản mới sẽ được đăng tại `/privacy` kèm ngày cập nhật và thông báo trong hệ thống.
