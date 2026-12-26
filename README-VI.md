# STP — Share Training Points

Website cộng đồng sinh viên xây dựng bằng Next.js 16, React, TypeScript và Firebase. Giao diện mặc định tiếng Việt/chế độ sáng, dùng xanh dương làm màu chính và đỏ làm màu nhấn. STP là dự án cộng đồng độc lập, không phải website chính thức của TDTU.

## 1. Yêu cầu

- Node.js 22.x.
- Bun (khuyến nghị vì repository có `bun.lock`) hoặc npm.
- Firebase project đã bật Authentication (Email/Password), Firestore và Storage.

## 2. Chạy local

1. Sao chép `.env.example` thành `.env.local`.
2. Điền Firebase Web App config vào các biến `NEXT_PUBLIC_FIREBASE_*`.
3. Điền Firebase Admin service account JSON một dòng vào `FIREBASE_SERVICE_ACCOUNT_JSON`.
4. Tạo `IDENTIFIER_HASH_SECRET` ngẫu nhiên tối thiểu 32 ký tự; giữ nguyên giá trị này lâu dài.
5. Cấu hình `GROQ_API_KEY` (và tùy chọn `GROQ_MODEL`) trong môi trường máy chủ — hoặc gán khóa qua trang `/admin/monitoring` — để bật Trợ lý AI. Không dùng tiền tố `NEXT_PUBLIC_` cho khóa bí mật.
6. Cài và chạy:

```bash
bun install --frozen-lockfile
bun run dev
```

Repository có sẵn `bun.lock` đồng bộ với `package.json`; còn GitHub Actions CI dùng Node.js 22 với `npm install --no-audit --no-fund` (chưa có `package-lock.json`).

Mở `http://localhost:3000`.

## 3. Tính năng trong source

- Trang chủ, DRL, Forum, Tin tức, Cơ hội, Công cụ, Tài liệu, Xếp hạng đóng góp, Hồ sơ, Cài đặt, Thông báo, Mục đã lưu và các trang quản trị.
- Đăng ký qua backend Firebase Admin, giữ claim duy nhất cho Gmail/username/mã sinh viên; có giới hạn đăng ký theo IP và yêu cầu xác minh email.
- AI chat xác thực Firebase ID token, kiểm tra trạng thái thành viên, tối đa 2 lượt/ngày/tài khoản với gói Free (không giới hạn với Premium) và 750 từ/lượt.
- Forum hỗ trợ đăng bài, bình luận, reaction, sửa/xóa bài của chính mình và báo cáo nội dung.
- Lưu nội dung Tin tức, Cơ hội, Công cụ, Tài liệu và bài Forum; tìm kiếm toàn trang trên các bản ghi đã xuất bản gần đây.
- Theo dõi hồ sơ thành viên; xếp hạng đóng góp cộng đồng dựa trên bài Forum và tài liệu được duyệt.
- Quản trị tài liệu, công cụ, cơ hội, tin tức, báo cáo, thông báo; Super Admin có thể xem danh sách và tạm khóa/mở khóa tài khoản.
- Ghi nhật ký thao tác quản trị qua API server; có trang tổng quan số lượng bản ghi và endpoint `/api/health`.
- Có script backup Firestore và restore dạng merge (không tự xóa dữ liệu hiện có).

## 4. Cấu hình Firebase và deploy

1. Tạo Firebase project, bật Email/Password Authentication, Firestore và Storage.
2. Kiểm tra project/database ID trong `.env.local` và `firebase-applet-config.json`. Source hiện dùng Firestore named database; `firebase.json` phải có đúng `database` ID đó. Nếu đổi `NEXT_PUBLIC_FIREBASE_DATABASE_ID`, hãy đổi đồng thời `firebase.json`.
3. Deploy Rules và index:

```bash
firebase login
firebase use --add
firebase deploy --only firestore,storage
```

4. Thêm domain Vercel vào Firebase Authentication → Authorized domains.
5. Đặt các biến môi trường tương ứng trong Vercel Project Settings → Environment Variables rồi deploy lại.
6. GitHub Actions chạy trên Node.js 22 (`npm install --no-audit --no-fund`): typecheck, lint (gồm Firestore rules), source audit, unit tests, production build và job kiểm thử Firestore/Storage Rules bằng emulator (`npm run test:rules` với Java 21) trên push/PR vào `main`.

## 5. Tạo Super Admin đầu tiên

Không có tài khoản quản trị được nhúng sẵn trong source. Sau khi cấu hình Firebase Admin và `IDENTIFIER_HASH_SECRET`, thêm các biến sau vào `.env.local`:

```env
ADMIN_EMAIL=dia-chi-email-quan-tri-thuc-te@gmail.com
ADMIN_USERNAME=ten_dang_nhap_admin_rieng
ADMIN_PASSWORD=MAT_KHAU_TAM_CHI_DUNG_MOT_LAN
IDENTIFIER_HASH_SECRET=CHUOI_NGAU_NHIEN_TOI_THIEU_32_KY_TU
```

Tạo chuỗi ngẫu nhiên trên PowerShell:

```powershell
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
```

Chạy một lần:

```bash
npm run admin:bootstrap
```

Xác minh email, đăng nhập bằng username/mật khẩu tạm, đổi mật khẩu ngay lần đầu và xóa `ADMIN_PASSWORD` khỏi `.env.local`. Không commit `.env.local`, Service Account JSON, mật khẩu hoặc secret lên GitHub.

## 6. Backup và khôi phục Firestore

Backup (tệp có chứa dữ liệu cá nhân, phải bảo vệ và không gửi công khai):

```bash
npm run backup:firestore
```

Khôi phục dạng merge; chỉ ghi đè/ghép document trong snapshot, không xóa document khác. Phải kiểm tra đúng project và xác nhận tường minh:

```bash
CONFIRM_RESTORE=YES node --env-file=.env.local scripts/restore-firestore.mjs backups/ten-file-backup.json
```

Trước khi restore production, hãy sao lưu thêm một bản hiện trạng và kiểm tra dữ liệu trên Firebase Console.

## 7. Giới hạn cần biết trước production

- DRL scan vẫn trả HTTP 501 cho đến khi có API/SSO/export được TDTU cho phép. Không nhập mật khẩu cổng sinh viên vào STP; không xem dữ liệu nhập tay là kết quả chính thức.
- Xếp hạng STP là điểm đóng góp cộng đồng theo công thức công khai trong trang, không phải điểm DRL.
- Global Search tìm trong tối đa 40 bản ghi mới nhất của mỗi nhóm nội dung; không phải công cụ tìm kiếm toàn bộ lịch sử.
- Recommendation Engine hiện dùng quy tắc theo danh mục nội dung đã lưu, chưa phải mô hình ML/AI.
- Monitoring là health/configuration và số lượng collection; chưa phải APM, distributed tracing hay hệ thống theo dõi uptime bên ngoài.
- Rules Storage chưa thể kiểm tra trạng thái Firestore `suspended` đối với mọi token Storage đã phát hành. Khi khóa tài khoản, cần thu hồi phiên và rà soát quyền truy cập Storage.
- Việc nhập mã sinh viên chỉ kiểm tra định dạng/trùng lặp; xác minh danh tính thật cần nguồn được TDTU cho phép hoặc quy trình duyệt thủ công.
- Kiểm thử Firestore/Storage Rules trên Firebase Emulator đã được cấu hình trong GitHub Actions CI (`test:rules`). Trước khi đưa production vẫn cần chạy kiểm tra với cấu hình dự án thật.

Đọc thêm `docs/SECURITY.md`, `docs/DRL-INTEGRATION.md` và `docs/DEPLOYMENT-CHECKLIST.md`.
