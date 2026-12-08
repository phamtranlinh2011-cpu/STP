# STP — Share Training Points

Website cộng đồng sinh viên xây dựng bằng Next.js, Firebase và Vercel. Giao diện mặc định **Tiếng Việt + chế độ sáng**, sử dụng xanh dương TDTU làm màu chính và đỏ làm màu nhấn.

## Chạy dự án

1. Cài Node.js 22.x, Git và npm.
2. Sao chép `.env.example` thành `.env.local`.
3. Cấu hình Firebase Web App, Firebase Admin Service Account và Cloudflare Turnstile.
4. Chạy:

```bash
npm install
npm run dev
```

Truy cập `http://localhost:3000`.

## Đưa source lên GitHub thủ công

1. Tạo repository mới tên `STP` trên GitHub.
2. Giải nén dự án và tải **nội dung bên trong thư mục STP** lên thư mục gốc của repository (không tải file ZIP lồng vào repository).
3. Không tải `.env.local`, Service Account JSON, mật khẩu hoặc khóa bí mật lên GitHub.
4. Import repository `STP` vào Vercel, khai báo biến môi trường và deploy.

## Tình trạng tính năng

- Có giao diện Home, DRL, Forum, News, Opportunities, Profile, Settings, Notifications, Admin, About.
- Đăng ký/đăng nhập/khôi phục mật khẩu Firebase; thành viên đăng nhập bằng Gmail hoặc username. Đăng ký chỉ nhận Gmail @gmail.com, có CAPTCHA server-side, xác minh email và transaction giữ duy nhất Gmail, username, mã sinh viên.
- Forum tạo/đọc bài viết qua Firestore.
- News/Opportunities đọc dữ liệu Firestore.
- Theme và ngôn ngữ lưu trên Firestore với thành viên đã đăng nhập.
- DRL có giao diện và endpoint an toàn dạng placeholder; chưa quét cổng TDTU cho đến khi có phương thức tích hợp được trường cho phép.

Đọc `README.md`, `docs/DRL-INTEGRATION.md` và `docs/DEPLOYMENT-CHECKLIST.md` trước khi triển khai production.


## Tạo tài khoản quản trị đầu tiên

STP không chứa sẵn tài khoản admin trong mã nguồn. Sau khi cấu hình Firebase Admin Service Account và `IDENTIFIER_HASH_SECRET` (một chuỗi ngẫu nhiên dài ít nhất 32 ký tự, phải giữ ổn định lâu dài):

1. Điền các biến này vào `.env.local` (không commit file này). Thay dòng `ADMIN_PASSWORD` bằng mật khẩu khởi tạo được cung cấp riêng; không ghi mật khẩu đó vào bất kỳ file source/tài liệu nào:

```env
ADMIN_EMAIL=dia-chi-email-quan-tri-thuc-te@gmail.com
ADMIN_USERNAME=ten_dang_nhap_admin_rieng
ADMIN_PASSWORD=DIEN_MAT_KHAU_TAM_TRONG_ENV_LOCAL
IDENTIFIER_HASH_SECRET=PASTE_RANDOM_64_HEX_CHARACTERS_HERE
```

Tạo chuỗi bí mật trên PowerShell bằng lệnh `[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()` rồi thay giá trị mẫu của `IDENTIFIER_HASH_SECRET` bằng kết quả. Giữ nguyên chuỗi này lâu dài vì nó được dùng để tạo chỉ mục duy nhất cho username, email và mã sinh viên.

2. Chạy một lần:

```bash
npm run admin:bootstrap
```

Script tạo tài khoản `super_admin`, gắn username được cấu hình riêng trong `.env.local` và đặt cờ bắt buộc đổi mật khẩu. Đăng nhập bằng username đã cấu hình cùng mật khẩu khởi tạo; không ghi mật khẩu này vào source hoặc repository. Email admin phải là hộp thư thật để nhận liên kết xác minh; hãy xác minh email trước khi đăng nhập. Username được xác thực ở backend qua Firebase Authentication; email thật không được trả về trình duyệt khi đăng nhập bằng username.

3. Sau khi bootstrap thành công, xóa `ADMIN_PASSWORD` khỏi `.env.local` và không đưa bất kỳ biến bí mật nào lên GitHub/Vercel. Khi đăng nhập lần đầu, STP chuyển admin tới Cài đặt để đổi mật khẩu mới tối thiểu 10 ký tự.

Nếu username hoặc email đã thuộc tài khoản khác, script sẽ dừng thay vì tự nâng quyền một tài khoản thường thành admin. Không chạy bootstrap lặp lại sau khi tài khoản admin đã được tạo. Script sẽ dừng nếu admin đã tồn tại và không tự đặt lại mật khẩu; khi cần khôi phục, dùng quy trình đặt lại mật khẩu an toàn trong Firebase Console.

## Giới hạn đăng nhập username và dọn dữ liệu giới hạn

API đăng nhập bằng username (thành viên và admin) giới hạn 8 lần thử trong 15 phút cho mỗi IP/username và 30 lần cho mỗi username. Trong Firebase Console, bật Firestore TTL cho collection `authLoginAttempts`, field `expiresAt`, để tự động dọn bản ghi hết hạn.

Firestore và Cloud Storage chỉ cấp quyền cho phiên đã xác minh email (trừ các nội dung công khai). Sau khi xác minh email admin, đăng nhập lại và đổi mật khẩu khởi tạo trước khi sử dụng quyền quản trị.

## Lưu ý về mức độ hoàn thiện

DRL hiện là placeholder an toàn và chưa kết nối cổng sinh viên TDTU. News, Opportunities, Notifications và Admin Dashboard vẫn cần màn hình quản trị/CRUD và dữ liệu thực trước khi dùng như một sản phẩm production. Đọc `docs/DEPLOYMENT-CHECKLIST.md` trước khi mở đăng ký công khai.


## Cloudflare Turnstile cho đăng ký

Trong `.env.local`, thêm các dòng sau vào file hiện có (không xóa các biến Firebase):

```env
NEXT_PUBLIC_TURNSTILE_SITE_KEY=0x4AAAAAAGmLHhVcKn4NvLeS
TURNSTILE_SECRET_KEY=SECRET_KEY_MOI_SAU_KHI_ROTATE
NEXT_PUBLIC_APP_URL=https://tdtu-phi.vercel.app
```

`NEXT_PUBLIC_TURNSTILE_SITE_KEY` là public; `TURNSTILE_SECRET_KEY` chỉ ở server. Secret Key đã từng được gửi trong chat cần rotate tại Cloudflare trước khi dùng production. Trên Vercel, đặt cùng ba biến trong Project Settings → Environment Variables, sau đó redeploy. Widget Cloudflare phải cho phép hostname `tdtu-phi.vercel.app`; thêm `localhost` nếu chạy local. Xem `docs/SECURITY-AND-TURNSTILE.md`.
