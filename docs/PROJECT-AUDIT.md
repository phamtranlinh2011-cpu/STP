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
| TypeScript/TSX parse bằng TypeScript compiler API | 61 tệp, không có lỗi parse |
| TypeScript transpile syntax | 61 tệp, 0 lỗi cú pháp |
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


## 5. Bổ sung giao diện Forum và mục đã lưu (09/12/2026)

- Trang quản trị báo cáo chuyển sang bảng kiểm duyệt, có bộ lọc Mới/Đang xử lý/Đã xử lý và thao tác icon.
- Bài Forum: nút sửa/xóa của tác giả chỉ còn icon, được đặt ở góc trên bên phải.
- Nút thích có trạng thái màu, hiển thị số lượt thích. Thao tác thích được chuyển sang API Firebase Admin dùng transaction, cập nhật `forumReactions` và `forumPosts.reactionCount` đồng bộ.
- Form viết bài hiển thị dưới dạng modal giữa màn hình; hỗ trợ ảnh JPG/PNG/WebP tối đa 5 MB, upload vào `forum-images/{uid}` và lưu URL trong bài viết. Firestore Rules đã cho phép trường `imageUrl` hợp lệ.
- Nút lưu đổi màu khi đã lưu. Trang Mục đã lưu đọc/xóa qua API server đã xác thực UID, tránh phụ thuộc truy vấn Firestore phía client; giới hạn trả về 200 mục mới nhất.
- Thêm animation cho modal, thẻ bài, nút thao tác; giữ hỗ trợ `prefers-reduced-motion`.
- Bổ sung title/tooltip thương hiệu và mẫu metadata title đầy đủ.
- Đổi Gemini sang model ID `gemini-3.5-flash`; đọc key từ `GEMINI_API_KEY` và model từ `GEMINI_MODEL` phía server. Khóa bí mật không được đóng gói vào source ZIP; file cấu hình env được cung cấp riêng.

### Kiểm tra phần bổ sung

| Kiểm tra | Kết quả |
|---|---|
| TypeScript/TSX transpile parse | 61 tệp, 0 lỗi cú pháp |
| `npm run typecheck` | Chưa thể hoàn tất do ZIP không có `node_modules`; TypeScript không tìm thấy Next.js, React, Firebase và type definitions |
| ESLint / Next build | Chưa chạy vì dependencies chưa được cài |
| Firebase Rules Emulator / Storage upload / reaction API | Chưa chạy tích hợp do chưa có emulator và credentials trong môi trường |
| Kiểm thử giao diện trình duyệt | Chưa thực hiện |

Lưu ý: thao tác thích hiện tính lại số reaction của bài trong transaction để bù các reaction cũ trước khi ghi bộ đếm. Truy vấn này đọc reaction docs gắn với bài viết; khi bài có lượng thích rất lớn nên chuyển sang counter shard/Cloud Functions để giảm số đọc và tranh chấp.


## 6. Settings, Profile and Notifications 2.0 (09/12/2026)

- Settings is reorganized into six categories and now supports system theme, language, notification preferences, profile privacy, reduced motion, compact layout, text scale, provider-aware email/password controls, session revocation and reviewed account-deletion requests. Preference writes now propagate Firestore errors and roll back optimistic UI state rather than showing false success.
- Profile supports avatar/cover uploads, display-name/bio/username editing, HMAC-backed username uniqueness claims, privacy visibility, activity tabs, contribution statistics, community achievements, follow/unfollow, profile reporting and profile-level block/unblock. Username changes run through a server transaction that updates both user documents and uniqueness claims.
- Blocking removes follow relationships in both directions and prevents the blocked member from opening the blocker's profile or creating a follow relationship. It does not globally hide that member's authored content from every public community feed.
- Notifications now use a realtime listener for the latest 30 items, cursor pagination for older items, type/unread filters, date grouping, relative timestamps, per-item read/delete, mark-loaded-as-read, safe internal deep links and a navigation unread badge. Like/comment/follow producers create in-app notifications server-side when recipient preferences permit.
- Firestore Rules now check forced-password-change claims for verified member operations and profile access. Storage signed-in rules also deny uploads while a forced password change is pending.
- Profile image Storage limits and Firestore field allowlists now include cover URL, profile visibility and server-maintained received-like count.
- Added server APIs for safe profile update, username claim migration and block relationships. Follow checks block relationships within the same transaction to reduce follow/block race conditions. Comment creation re-checks that the parent post is still published inside its Firestore transaction.

### Additional current validation

| Check | Result |
|---|---|
| TypeScript/TSX parser + local import/dependency audit | 70 files parsed; no parser errors; local imports resolve |
| JSON configuration parse | Passed for package, TypeScript, Firebase and Firestore index configuration |
| JavaScript script syntax | All repository `.mjs` scripts pass `node --check` |
| CSS and Rules delimiter sanity | Passed structural delimiter checks; Firebase Rules compiler is not installed here |
| Secret scan in source tree | No Gemini API key pattern or private-key block detected |
| npm dependencies / typecheck / ESLint / Next build | Not runnable in this environment: `node_modules` is absent and package registry access timed out |
| Firebase Emulator integration / real Storage upload / Vercel deployment | Not run; requires Firebase CLI, project credentials and hosted environment |

Additional implementation details are in [`SETTINGS-PROFILE-NOTIFICATIONS-2.0.md`](SETTINGS-PROFILE-NOTIFICATIONS-2.0.md).

## 7. Rà soát bổ sung và trạng thái bàn giao (09/12/2026)

- Đã chạy lại `scripts/audit-source.mjs`: 70 tệp TypeScript/TSX được quét, đường dẫn import nội bộ resolve và dependencies được khai báo.
- Đã parse cú pháp độc lập 72 tệp `.ts`/`.tsx`: không có diagnostic cú pháp.
- Toàn bộ script `.mjs` đã qua `node --check`.
- CSS đã parse bằng PostCSS; 6 tệp JSON cấu hình parse thành công; 3 SVG trong `public` parse XML thành công.
- `firestore.rules` và `storage.rules` đã kiểm tra cân bằng dấu ngoặc/ký tự; đây chỉ là structural sanity check, không thay thế Firebase Rules compiler hoặc Emulator tests.
- Quét source không phát hiện mẫu Gemini API key/private-key block; không có `.env.local`, service-account JSON hoặc dữ liệu backup trong gói source.
- Đã loại `tsconfig.tsbuildinfo` khỏi source release.
- Đã bỏ nút tự đổi email chưa an toàn khỏi Settings. Quy trình đổi email chỉ được bật lại sau khi có giao dịch cập nhật Auth email, private profile và `emailClaims` nhất quán.
- `npm run typecheck` đã thử nhưng thất bại do môi trường không có `node_modules` (thiếu Next.js, React, Firebase và type definitions); lần cài package trước đó timeout vì không truy cập được npm registry. ESLint, Next production build, Firebase Emulator/Storage integration tests và Vercel deployment vì vậy chưa thể xác nhận trong môi trường này.

**Kết luận:** bản source đã hoàn tất nâng cấp Settings/Profile/Notifications 2.0 và các kiểm tra tĩnh nêu trên. Chưa được xem là production-verified cho tới khi typecheck, lint, build và Firebase Emulator/integration tests chạy thành công trong môi trường có dependencies và credentials.

## 8. Hoàn thiện các nhóm P0, Global Search, VI/EN và UX (09/12/2026)

Phần này là kết quả cập nhật mới nhất và thay thế các ghi chú phạm vi cũ ở các mục trên khi có khác biệt.

### 8.1. Storage security hardening

- Thêm kiểm tra chữ ký byte thực của JPEG/PNG/WebP, đối chiếu MIME với nội dung file, giới hạn dung lượng và quota theo UID.
- Upload/delete ảnh được chuyển qua `/api/media/upload`; API xác minh Firebase ID token với thu hồi token, trạng thái tài khoản, hồ sơ thành viên và quyền quản trị trước khi thao tác.
- Đọc ảnh qua `/api/media/sign` hoặc API hồ sơ; kiểm tra quyền xem hồ sơ/bài viết và cấp Google Cloud Storage V4 signed URL có thời hạn 10 phút.
- Client Storage SDK không còn được dùng để tải trực tiếp; `storage.rules` từ chối mọi read/write phía client. `adminStorageBucket()` được thêm làm điểm truy cập Storage Admin ở máy chủ.
- Ảnh đại diện/ảnh bìa/bài Forum được resize và re-encode WebP ở trình duyệt khi hỗ trợ, loại metadata EXIF trong luồng re-encode; máy chủ vẫn kiểm tra byte độc lập.
- Thêm `scripts/harden-storage-migration.mjs`: dry-run là mặc định; áp dụng phải truyền `--confirm`. Script chuyển URL download đã nhận diện thành object path và xóa metadata download token cũ.
- **Giới hạn/rollout:** cần triển khai API mới trước, backup cả Firestore và Storage, chạy dry-run xem từng cảnh báo, thực hiện migration có chủ đích, sau đó mới triển khai deny-all `storage.rules`. Object path không nằm trong các vùng dữ liệu mà migration nhận diện phải được kiểm tra thủ công. Signed URL đã phát hành còn dùng được đến khi hết hạn tối đa 10 phút.

### 8.2. Automated tests và CI

- Thêm 6 unit tests cho backup key, AES-256-GCM, phát hiện thay đổi ciphertext/sai khóa, chữ ký ảnh, tìm kiếm tiếng Việt, validation backup Storage và xác nhận an toàn cho account deletion worker.
- Thêm Firestore Rules Emulator tests cho hồ sơ riêng tư, người dùng suspended, thông báo riêng tư, report moderation và ngăn tự cấp Admin/server reaction.
- Thêm Storage Rules Emulator tests; object được seed khi tắt rules trước khi xác nhận client read/write bị từ chối, tránh test sai do object không tồn tại.
- GitHub Actions chạy Bun frozen install, TypeScript, ESLint, unit tests, production build và Firestore/Storage Rules Emulator trên Java 21.

### 8.3. Account deletion workflow

- Thành viên gửi yêu cầu có xác nhận cụ thể; Admin xem xét/từ chối; chỉ Super Admin được duyệt.
- Duyệt chỉ đưa yêu cầu vào hàng đợi. Worker riêng phải chạy thủ công với xác nhận rõ `npm run process:account-deletions -- --confirm`; package script không cài sẵn `--confirm`.
- Worker kiểm tra yêu cầu/role, phục hồi yêu cầu `processing` cũ hơn 15 phút, thu hồi refresh token và vô hiệu hóa Auth user, xóa dữ liệu/nội dung/media/claims thuộc UID trong phạm vi được hỗ trợ, sau đó ghi receipt UID dạng HMAC.
- Có unit test ngăn lệnh mặc định kích hoạt thao tác xóa không thể hoàn tác.
- **Giới hạn:** cần diễn tập staging và đối chiếu chính sách lưu trữ trước production; Auth user và provider/password credentials không nằm trong backup Firestore/Storage. Tài khoản Admin phải được demote trước khi xử lý xóa.

### 8.4. Backup/restore encryption

- Firestore và Storage backup dùng AES-256-GCM, SHA-256 sidecar và yêu cầu `STP_BACKUP_ENCRYPTION_KEY` riêng 32 byte.
- Có script tạo key, verify, backup và restore; restore mặc định dry-run, Firestore merge không xóa document thiếu trong backup, Storage bỏ qua object đã tồn tại trừ khi người vận hành chủ ý overwrite kèm xác nhận.
- Storage backup đặt ngưỡng an toàn 10.000 object/100 MB; cần giải pháp bucket export được quản lý khi vượt ngưỡng.
- **Giới hạn:** backup hiện chỉ bao gồm Firestore documents và Cloud Storage objects; không chứa Firebase Auth users, password hashes, provider credentials, lịch tác vụ, Hosting config hoặc third-party secrets. Bắt buộc thử restore ở project staging riêng.

### 8.5. Global Search

- Tìm kiếm được chuyển qua `/api/search`, xác thực thành viên active/verified, giới hạn 15 truy vấn/phút/UID và trả tối đa 30 kết quả trên News, Opportunities, Tools, Materials, Forum.
- Index chuẩn hóa dấu tiếng Việt (ví dụ `Điểm rèn luyện` khớp `diem ren luyen`), giới hạn số token/prefix mỗi tài liệu để tránh index bùng nổ.
- Có `npm run reindex:search` cho dữ liệu cũ; luồng tạo/cập nhật/xuất bản trong ứng dụng tự đồng bộ index.
- Component hỗ trợ debounce, AbortController, bàn phím/ARIA, điều hướng đúng nội dung; nếu kết quả nằm ngoài trang hiện tại thì tải đúng bản ghi, cuộn và highlight mục tiêu.
- **Giới hạn:** đây là search token-prefix có giới hạn, không phải full-text search engine; kết quả bị giới hạn tổng và theo nguồn. Sau deploy lần đầu hoặc bulk import phải chạy reindex.

### 8.6. VI/EN

- Bổ sung locale cho workspace và các trang xác thực, Settings/Profile/Notifications, Home, DRL, Forum, News, Opportunities, Tools, Materials, Ranking, Admin, About, Terms/Privacy và Chat.
- Khách lưu lựa chọn locale/theme ở localStorage; thành viên lưu Preferences trong Firestore. Thông báo like/comment/follow dịch khi hiển thị theo locale.
- Nội dung do người dùng viết, tin tức và thông báo quản trị không được tự dịch; nội dung này giữ nguyên ngôn ngữ gốc. Một số lỗi API/backend nội bộ có thể còn chuỗi ngôn ngữ gốc.

### 8.7. UX, performance và accessibility (Part 4)

- Chuẩn hóa loading skeleton và error/retry ở các trang nội dung chính, hồ sơ, bookmarks, ranking, Forum và các trang quản trị; notification có skeleton và trạng thái tải thêm.
- Bổ sung breakpoint nhỏ cho màn hình 480/360 px, co giãn toolbar/forms/cards, bảng có vùng cuộn và tối ưu điều hướng mobile.
- Tải ảnh theo kích thước hiển thị, lazy-load ảnh nội dung; re-encode ảnh upload thành WebP và giới hạn kích thước trước gửi.
- Firestore query có giới hạn ở các danh sách chính; Profile activity, notification, comments và Admin view có giới hạn/pagination tương ứng. Ranking/recommendation hiện vẫn dùng tập dữ liệu được giới hạn, không phải tổng hợp toàn bộ lịch sử.
- Bổ sung focus-visible, skip-link, main landmark, ARIA labels/roles, scroll margin cho search target, hỗ trợ `prefers-contrast: more` và `prefers-reduced-motion`.
- Giữ animation có kiểm soát cho nút, modal, thẻ và chuyển trang; tôn trọng cài đặt giảm chuyển động.

### 8.8. Kiểm tra mới nhất trong môi trường thực hiện

| Kiểm tra | Kết quả |
|---|---|
| `node --test tests/unit/*.test.mjs` | 6/6 passed |
| `node --check` tất cả `.mjs` trong `scripts/` và `tests/` | Passed |
| `scripts/audit-source.mjs` | Passed: 80 TypeScript/TSX files parsed, local imports resolved, dependencies declared, config valid |
| JSON (`package`, `tsconfig`, Firebase configs, indexes) | 6/6 parse hợp lệ |
| PostCSS parse `globals.css` | Passed |
| XML parse 3 SVG trong `public/` | Passed |
| Firestore/Storage Rules delimiter review | Firestore block delimiter sanity passed; Storage Rules dùng `{bucket}` và `{uid}` làm wildcard path nên không thể dùng bộ đếm ngoặc thông thường. Chưa chạy Rules compiler. |
| `npm run typecheck` | Không hoàn tất: môi trường không có `node_modules`, thiếu Next/React/Firebase typings |
| `npm run lint` | Không chạy: `eslint` chưa được cài |
| `npm run build` | Không chạy: `next` chưa được cài |
| `npm run test:rules` | Không chạy: thiếu `@firebase/rules-unit-testing` và Firebase Emulator CLI |
| Firebase staging/production, Storage upload thực, Vercel deploy | Chưa thực hiện |

**Bàn giao:** source đã được cập nhật và kiểm tra tĩnh. Không được xem là production-verified cho tới khi CI chạy xanh và có diễn tập Firebase staging, storage migration, backup/restore và account deletion trong môi trường riêng.


## 7. Rà soát bổ sung sau kiểm tra sâu (10/12/2026)

- Đã xác nhận Global Search có các điểm gọi `syncSearchIndex` sau khi xuất bản nội dung trong Forum, News, Materials, Tools và Opportunities. Nhận định trước đó rằng không có nơi gọi là không chính xác.
- Sửa Firestore Rules của `forumReactions`: thành viên chỉ được đọc reaction có `uid` của chính mình; không còn quyền đọc toàn bộ đồ thị lượt thích của thành viên khác. Bổ sung kiểm thử Rules cho trường hợp đọc reaction của mình và của người khác.
- Sửa API hồ sơ công khai: hồ sơ thuộc tài khoản không còn trạng thái `active` trả về 404, không tiếp tục phát hành signed URL ảnh và dữ liệu hoạt động.
- Giới hạn multipart request tải ảnh ở mức 4.25 MiB và giới hạn file cover/forum còn 4 MiB để có khoảng trống cho multipart overhead trong môi trường serverless. Đồng bộ giới hạn và thông báo ở UI.
- Kiểm thử unit hiện chạy trực tiếp: 6/6 đạt. Firebase Rules Emulator chưa chạy vì thiếu Firebase test tooling/emulator. Typecheck/lint/build vẫn chưa chạy do npm install timeout khi truy cập registry.
