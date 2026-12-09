# STP — Báo cáo cập nhật source và rà soát

Ngày rà soát: 09/12/2026  
Nguồn: `STP-main.zip` trong Thư viện, bản tải lên gần nhất trong các tệp STP được tìm thấy.  
Phạm vi: sửa source cục bộ, rà soát tĩnh và đóng gói; chưa triển khai lên GitHub/Vercel.

## 1. Các sửa đổi đã thực hiện

### Bảo mật tài khoản và API

- Chuyển đăng ký thành viên sang Firebase Admin phía máy chủ; không còn fallback cho phép trình duyệt tự tạo hồ sơ/member ID/claim.
- Yêu cầu biểu mẫu đăng ký đầy đủ, đồng ý điều khoản, Gmail, username, mã sinh viên và mật khẩu đúng định dạng; giữ claim duy nhất cho Gmail đã chuẩn hóa, username và mã sinh viên.
- Thêm giới hạn đăng ký theo IP (5 lần/15 phút, khóa IP được HMAC trước khi ghi Firestore); bỏ checkbox `notBot` phía client vì không phải biện pháp chống bot có thẩm quyền.
- Sửa đồng bộ tài khoản để chỉ kích hoạt tài khoản `pending_email`/`active` đã có hồ sơ hợp lệ; không thể tự chuyển `suspended` về `active`.
- Đồng bộ trạng thái email đã xác minh vào `users`, `privateUsers` và hồ sơ công khai tương ứng.
- Thêm nhánh đồng bộ riêng cho Super Admin được bootstrap qua tài liệu `admins/{uid}` và loại tài khoản `administrator`; nhánh này không nới điều kiện cho tài khoản thành viên.
- Đăng nhập Google chỉ được tiếp tục với tài khoản đã có hồ sơ STP hợp lệ; không tự tạo hồ sơ thành viên từ tên/email Google.
- Kiểm tra trạng thái tài khoản và quyền trước các API đăng nhập/quản trị.
- AI Chat xác thực Firebase ID token, email đã xác minh, tài khoản active và hồ sơ thành viên hợp lệ; giới hạn tối đa 750 từ/lượt và 3 lượt/ngày theo UID, ngày Việt Nam. Giới hạn được kiểm tra lại tại máy chủ, không dựa riêng vào UI.
- Xóa email Super Admin hard-code khỏi source và chuyển kiểm tra quyền sang `admins/{uid}`; chặn quyền quản trị khi token yêu cầu đổi mật khẩu.
- Siết Firestore Rules: không cho client tự tạo `users`, `publicProfiles`, claims hoặc tăng counter Member ID; kiểm tra trạng thái active, terms, nội dung Forum, bình luận, DRL, thông báo, report, bookmark, follow và reaction.
- Thêm API server-side cho audit log, quản lý trạng thái thành viên, danh sách thành viên và metrics; phân quyền Super Admin ở backend.

### Chức năng cộng đồng và quản trị

- Forum: tạo/xem bài, chỉnh sửa/xóa bài của chính mình, bình luận, reaction, lưu bài và báo cáo bài viết.
- Hồ sơ: thêm theo dõi thành viên và cập nhật hồ sơ công khai.
- Mục đã lưu: thêm trang danh sách bookmark, bỏ lưu nội dung.
- Notifications: đọc thông báo của tài khoản, đánh dấu từng thông báo hoặc tất cả là đã đọc.
- Global Search: tìm trên các nội dung đã xuất bản gần đây thuộc News, Opportunities, Tools, Materials và Forum.
- Ranking: xếp hạng đóng góp cộng đồng từ bài Forum và tài liệu được duyệt; có ghi chú đây không phải điểm rèn luyện chính thức của TDTU.
- Recommendations: gợi ý theo danh mục nội dung đã lưu; đây là hệ thống theo luật đơn giản, không phải mô hình ML/AI.
- Admin: thêm trang hàng đợi báo cáo, audit log, quản lý tin tức/thông báo, danh sách và khóa/mở khóa tài khoản bằng Super Admin, cùng metrics cơ bản.
- Thêm endpoint `/api/health`.

### Vận hành và dọn source

- Thêm script backup Firestore và khôi phục dạng merge có xác nhận rõ; restore không tự xóa các document đang tồn tại.
- Thêm `.gitignore` cho secrets, dependencies, build output, cache và backup dữ liệu.
- Xóa tệp `admin.ts` gốc không còn được import (đã có `src/lib/firebase/admin.ts` là module đang sử dụng), xóa TypeScript build cache và script vá tạm.
- Xóa tài liệu tích hợp chống bot cũ; mã giao diện/backend hiện không còn phụ thuộc tích hợp này.
- Cập nhật README, hướng dẫn triển khai, hướng dẫn bảo mật và báo cáo rà soát.
- Thêm GitHub Actions workflow để chạy cài dependencies, typecheck, lint và build trên push/PR vào `main`.

## 2. Kết quả kiểm tra thực tế trong môi trường này

| Kiểm tra | Kết quả |
|---|---|
| Giải nén ZIP nguồn | Thành công |
| TypeScript/TSX parse bằng TypeScript compiler API | 59 tệp, không có lỗi parse |
| TypeScript transpile syntax | 59 tệp, 0 lỗi cú pháp |
| Kiểm tra import nội bộ và dependency khai báo | Đạt |
| Parse JSON (`package.json`, `tsconfig.json`, `firebase.json`, `firestore.indexes.json`) | Đạt |
| `node --check` các script `.mjs` | Đạt |
| Rà soát tích hợp chống bot cũ | Không còn mã hoặc tài liệu cấu hình cũ trong source/docs |
| `tsc --noEmit` | Không thể kết luận: môi trường không có `node_modules`, thiếu Next/React/Firebase và type definitions |
| ESLint | Chưa chạy: ESLint/dependencies chưa được cài |
| Next production build | Chưa chạy: dependencies chưa được cài |
| Firebase Rules Emulator tests | Chưa chạy: Firebase CLI/emulator và bộ test Rules chưa có trong môi trường |
| Kiểm thử tích hợp Firebase/Auth/Storage và production Vercel | Chưa chạy |

Lý do không cài được dependencies: lệnh cài qua npm đã hết thời gian chờ và môi trường không phân giải được `registry.npmjs.org`. Kết quả parse/transpile không thay thế cho kiểm tra type đầy đủ, lint, build hoặc kiểm thử runtime.

## 3. Tính năng có thật và giới hạn còn lại

- **DRL tự động:** chưa tích hợp. `/api/drl/scan` vẫn trả HTTP 501 cho đến khi có API/SSO/export do TDTU cho phép. Điểm nhập thủ công không phải dữ liệu chính thức.
- **Global Search:** hiện tìm tối đa 40 bản ghi mới nhất mỗi nhóm, không quét toàn bộ lịch sử.
- **Recommendation:** hiện dựa vào danh mục bookmark, chưa phải AI/ML.
- **Ranking:** điểm đóng góp STP, không phải điểm DRL/TDTU.
- **Monitoring:** health/config và số lượng collection; chưa có APM, tracing, cảnh báo uptime hoặc ngân sách.
- **VI/EN:** các trang chính có phần dịch, nhưng chưa bảo đảm toàn bộ câu chữ/metadata/empty state đều dịch đồng nhất.
- **RBAC:** quyền Admin/Super Admin đã được kiểm tra phía server/Rules; chưa có ma trận quyền chi tiết tự cấu hình theo từng hành động.
- **Storage:** Storage Rules chưa kiểm tra được trạng thái Firestore `suspended` cho mọi token Storage đã phát hành. Cần thu hồi phiên, kiểm tra quy tắc Storage và chính sách đường dẫn khi khóa tài khoản.
- **Xác minh sinh viên:** biểu mẫu kiểm tra định dạng và trùng lặp; chưa chứng minh danh tính thật. Cần nguồn được TDTU cho phép hoặc quy trình duyệt thủ công.
- **Backup:** script yêu cầu Firebase Admin credentials và phải được chạy định kỳ ở môi trường tin cậy; tệp backup chứa dữ liệu cá nhân, cần mã hóa và lưu riêng.
- **Firestore Rules tests:** chưa có bộ test tự động hoàn chỉnh chạy được trong gói source này.

## 4. Các bước bắt buộc trước khi production

1. Trên môi trường có mạng, dùng Node.js 22 và Bun để chạy `bun install --frozen-lockfile`, `bun run typecheck`, `bun run lint`, `bun run build`.
2. Bổ sung/chạy Firebase Emulator Rules tests và sửa mọi lỗi thực tế từ emulator.
3. Kiểm tra cấu hình Firebase Web, Admin service account, HMAC secret, Gemini key, Auth authorized domains, Firestore database ID, indexes và Storage Rules.
4. Kiểm tra register, email verification, Google login cho tài khoản đã có hồ sơ, login username, khóa tài khoản, quota AI 3 lượt/ngày và giới hạn 750 từ.
5. Thử backup/restore trên Firebase project staging; không thử restore trực tiếp trên production.
6. Xác minh UI trên desktop/tablet/mobile và kiểm tra đầy đủ bản dịch tiếng Anh.
7. Chỉ triển khai khi GitHub Actions xanh và đã kiểm tra cấu hình/bảo mật production.

## 5. Trạng thái bàn giao

Bản ZIP bàn giao là source đã được sửa và rà soát tĩnh. Không có `.env.local`, Firebase service account, `node_modules`, `.next`, cache build hay bản backup dữ liệu trong ZIP. Chưa có commit/push GitHub hoặc deploy Vercel từ môi trường này. Không xem bản bàn giao là đã được nghiệm thu production cho đến khi hoàn thành các bước tại mục 4.
