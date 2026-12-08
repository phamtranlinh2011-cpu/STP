# STP — Share Training Points

Website cộng đồng sinh viên xây dựng bằng Next.js, Firebase và Vercel. Giao diện mặc định **Tiếng Việt + chế độ sáng**, sử dụng xanh dương TDTU làm màu chính và đỏ làm màu nhấn.

## Chạy dự án

1. Cài Node.js 24 LTS, Git và npm.
2. Sao chép `.env.example` thành `.env.local`.
3. Cấu hình Firebase Web App, Firebase Admin Service Account và Cloudflare Turnstile.
4. Chạy:

```bash
npm install
npm run dev
```

Truy cập `http://localhost:3000`.

## Đưa lên GitHub

Cài GitHub CLI, chạy `gh auth login`, sau đó chạy PowerShell:

```powershell
.\publish.ps1
```

Script sẽ tạo repository private tên `STP` trên tài khoản GitHub đang đăng nhập và push code. Sau đó import repo vào Vercel, khai báo biến môi trường và deploy.

## Tình trạng tính năng

- Có giao diện Home, DRL, Forum, News, Opportunities, Profile, Settings, Notifications, Admin, About.
- Đăng ký/đăng nhập/khôi phục mật khẩu Firebase; đăng ký có CAPTCHA server-side, xác minh email và transaction giữ duy nhất Gmail, username, mã sinh viên.
- Forum tạo/đọc bài viết qua Firestore.
- News/Opportunities đọc dữ liệu Firestore.
- Theme và ngôn ngữ lưu trên Firestore với thành viên đã đăng nhập.
- DRL có giao diện và endpoint an toàn dạng placeholder; chưa quét cổng TDTU cho đến khi có phương thức tích hợp được trường cho phép.

Đọc `README.md`, `docs/DRL-INTEGRATION.md` và `docs/DEPLOYMENT-CHECKLIST.md` trước khi triển khai production.
