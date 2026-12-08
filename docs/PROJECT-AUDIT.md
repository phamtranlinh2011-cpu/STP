# STP — Báo cáo rà soát source

Ngày rà soát: 08/12/2026

## Đã dọn dẹp

- Xóa tiện ích tự tạo/push repository: source hiện chỉ giữ các tệp cần cho phát triển và triển khai thủ công.
- Xóa `tsconfig.tsbuildinfo`: đây là cache TypeScript được tạo tự động, không cần đưa lên GitHub.
- Giữ `README-VI.md`, `README.md`, `TERMS.md`, `PRIVACY.md` và các tài liệu trong `docs/` vì chúng phục vụ cài đặt, chính sách và tích hợp DRL.
- Giữ `.github/workflows/ci.yml` và `scripts/audit-source.mjs` để GitHub Actions có thể kiểm tra source sau khi push.

## Các lỗi/điểm yếu đã xử lý trong lần rà soát này

- Đổi endpoint đăng nhập username từ chỉ dành cho admin sang hỗ trợ mọi tài khoản STP có username claim; thành viên có thể đăng nhập bằng Gmail hoặc username.
- Sửa luồng hoàn tất đổi mật khẩu admin: Firebase Admin `UserMetadata` không cung cấp `passwordUpdatedAt`; endpoint mới đọc timestamp có thẩm quyền từ Firebase Auth `accounts:lookup` và so sánh với thời điểm bootstrap `mustChangePasswordAt` để không thể bỏ qua bằng cách đăng nhập lại mật khẩu tạm.
- Đồng bộ trạng thái xác minh email ở cả `users` và `privateUsers`.
- Siết Firestore Rules để tên người đăng bài/bình luận phải khớp hồ sơ của chính tài khoản, bình luận chỉ được tạo/đọc trên bài viết đã xuất bản, và dữ liệu bài viết/bình luận được kiểm tra kiểu/độ dài khi cập nhật.
- Reset theme/ngôn ngữ về mặc định khi đăng xuất hoặc chuyển tài khoản, tránh giữ tùy chọn của tài khoản trước.
- Giới hạn đăng ký theo Gmail `@gmail.com` ở backend và giao diện; chuẩn hóa alias Gmail (dấu chấm và phần `+tag`) trước khi tạo claim duy nhất để tránh đăng ký lặp cùng hộp thư.
- Bỏ import không sử dụng trong trang Admin.
- Bootstrap admin không tự đặt lại mật khẩu khi chạy lần thứ hai; tránh vô tình khóa lại tài khoản quản trị đã hoạt động.

## Kết quả kiểm tra tĩnh

- Các tệp TypeScript/TSX đã được parse bằng TypeScript compiler API, không phát hiện lỗi cú pháp.
- Các import nội bộ `@/` và relative import đã được kiểm tra theo đường dẫn source.
- Chạy lại `node scripts/audit-source.mjs` với TypeScript compiler có sẵn: đạt, 35 tệp TS/TSX được parse, không phát hiện import nội bộ bị thiếu. Kiểm tra này không thay thế ESLint cho cảnh báo import không sử dụng.
- Các file JSON cấu hình chính đã được parse.
- `scripts/bootstrap-admin.mjs` và các script Node đã được kiểm tra cú pháp.
- Không đóng gói `.env.local`, `node_modules`, `.next`, cache TypeScript hoặc Service Account JSON.

## Chưa thể xác nhận

- `npm install` bị timeout trong môi trường kiểm tra, nên chưa cài được dependencies. Vì vậy chưa chạy được `npm run typecheck`, `npm run lint`, `npm run build` hoặc bộ test Firebase Emulator. Không thể khẳng định hiện không còn lỗi compile/runtime. Dự án cũng chưa có `package-lock.json`, do đó phiên bản dependency cài mới có thể thay đổi trong phạm vi semver.
- Chưa có Firebase project của người dùng để kiểm thử Auth, Firestore, Storage, Turnstile, admin bootstrap hoặc các Rules với dữ liệu thật.
- Chưa triển khai lên Vercel nên chưa kiểm thử production deployment.

## Tính năng hiện có và giới hạn

- Có giao diện Home, ĐRL, Forum, News, Kiếm tiền, Profile, Settings, Notifications, Admin, About, Terms, Privacy và trang lỗi.
- Đăng ký/đăng nhập Firebase; Gmail, username và mã sinh viên được khóa duy nhất bằng HMAC claims trong Firestore; đăng ký có Turnstile server-side và email verification.
- Đăng nhập username hỗ trợ thành viên và admin; admin bootstrap yêu cầu Gmail thật, Service Account và bí mật HMAC ổn định.
- Forum hiện hỗ trợ tạo và liệt kê bài viết. Chưa có luồng bình luận, reaction, báo cáo và kiểm duyệt giao diện.
- News và Opportunities chỉ đọc dữ liệu đã xuất bản; chưa có CMS/CRUD cho biên tập viên/admin.
- Admin Dashboard hiện là màn hình khung và kiểm tra role, chưa có các công cụ quản lý thành viên/nội dung.
- Notifications hiện là empty state; chưa có luồng tạo, phân phối và đánh dấu đã đọc.
- Profile hiện chủ yếu hiển thị; chưa có form sửa hồ sơ/avatar.
- Chưa có upload UI dùng Cloud Storage.
- Chuyển ngôn ngữ hiện dịch các thành phần chung; nhiều nội dung riêng từng trang vẫn là tiếng Việt.
- DRL endpoint cố ý trả HTTP 501 cho đến khi có phương thức API/SSO/export được TDTU cho phép.
- Kiểm tra họ tên/mã sinh viên mới xác minh định dạng và trùng lặp; chưa chứng minh danh tính sinh viên. Cần nguồn xác minh được trường cho phép hoặc quy trình admin duyệt.

## Việc cần làm trước production

1. Cài dependencies và chạy `npm run audit:source`, `npm run typecheck`, `npm run lint`, `npm run build`.
2. Chạy Firebase Emulator Rules tests; hiện dự án chưa có bộ test Rules tự động.
3. Cấu hình Firebase Auth, Firestore, Storage, Turnstile, Service Account và các biến môi trường trên Vercel.
4. Tạo admin bằng `npm run admin:bootstrap`, xác minh Gmail và đổi mật khẩu tạm. Không commit mật khẩu hoặc Service Account.
5. Hoàn thiện Admin CMS, Forum comments/reactions/moderation, notifications, profile editing và toàn bộ bản dịch English.
6. Chỉ tích hợp quét DRL sau khi phương thức truy cập được TDTU cho phép.
7. Bổ sung liên hệ chính sách, thời hạn lưu trữ dữ liệu, backups, monitoring và budget alerts.
8. Tạo `package-lock.json` bằng `npm install` trên máy phát triển/CI ổn định rồi commit cùng source để cố định dependency.

## Cập nhật rà soát cuối ngày 08/12/2026

Xem `docs/FINAL-AUDIT-2026-12-08.md` để biết các sửa lỗi bổ sung, kiểm tra đã chạy và giới hạn xác minh. Lần rà soát cuối đã sửa race khi Firebase khôi phục phiên Admin, tránh đồng bộ hồ sơ lặp lại ở mọi lần refresh token, đồng bộ Node 22 giữa CI và cấu hình dự án, sửa logo SVG và mở rộng kiểm tra relative imports. `npm run typecheck`, `npm run lint`, `npm run build` và các kiểm thử Firebase thật vẫn chưa thể xác nhận trong môi trường này; bản phát hành hiện chưa có `package-lock.json`.
