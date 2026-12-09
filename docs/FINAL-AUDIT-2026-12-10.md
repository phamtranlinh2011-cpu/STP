# STP — Báo cáo rà soát tiếp theo

Ngày: 10/12/2026  
Nguồn: `STP-Production-Hardening-Search-UX-2026-12-09.zip` trong Thư viện.

## Các lỗi tìm thấy và đã sửa trong bản bàn giao này

1. **Lộ dữ liệu reaction:** `firestore.rules` trước đó cho phép mọi thành viên đã xác minh đọc toàn bộ `forumReactions`. Đã giới hạn `get/list` theo `existing().uid == request.auth.uid`. Đã thêm test hồi quy đọc reaction của mình thành công và đọc reaction người khác thất bại.
2. **Hồ sơ tài khoản bị đình chỉ:** API `GET /api/profile/[id]` trước đó xác minh trạng thái người xem nhưng chưa kiểm tra trạng thái tài khoản chủ hồ sơ. Đã yêu cầu tài khoản chủ hồ sơ tồn tại và `status === "active"` trước khi trả hoạt động và signed media URLs.
3. **Request tải ảnh lớn:** API media upload trước đó đọc `request.formData()` trước khi kiểm tra kích thước file. Đã thêm kiểm tra `Content-Length` trước khi parse multipart, giới hạn toàn request 4.25 MiB, giới hạn cover/forum 4 MiB và đồng bộ thông báo UI. Avatar giữ 3 MiB.
4. **Đính chính Global Search:** đã kiểm tra trực tiếp call sites; `syncSearchIndex` hiện được gọi trong Forum, News, Materials, Tools và Opportunities. Nhận định trước đó rằng không có nơi gọi index là sai.

## Kiểm tra đã chạy

| Kiểm tra | Kết quả |
|---|---|
| Giải nén ZIP gốc | PASS |
| Unit tests `node --test tests/unit/*.test.mjs` | 6/6 PASS |
| TypeScript/TSX parser (TypeScript compiler API có sẵn toàn cục) | 80 tệp, 0 lỗi cú pháp |
| `node --check` toàn bộ scripts `.mjs` | PASS |
| JSON cấu hình | PASS |
| Kiểm tra ZIP đầu ra | PASS |

## Chưa thể xác nhận

- `npm install` bị timeout khi truy cập npm registry.
- `tsc --noEmit` không thể hoàn tất do thiếu Next.js, React, Firebase, Firebase Admin và các typings; các lỗi JSX/type kéo theo không thể phân loại chính xác khi thiếu dependencies.
- ESLint, Next production build và Firebase Emulator Rules tests chưa chạy.
- Không có Firebase credentials để kiểm tra Auth/Firestore/Storage thực tế; không deploy GitHub/Vercel.

## Kết luận

Đã sửa các lỗi cụ thể nêu trên và chạy lại các kiểm tra cục bộ có thể thực hiện. Đây là bản source đã audit tĩnh, **chưa được chứng nhận production-ready** cho tới khi CI chạy xanh và Firebase Rules/API được kiểm tra trên staging.
