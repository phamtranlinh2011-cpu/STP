export type FaqCategoryId =
  | "overview"
  | "drl"
  | "content"
  | "community"
  | "safety"
  | "transparency";

export interface FaqCategory {
  id: FaqCategoryId;
  labelVi: string;
  labelEn: string;
}

export interface FaqEntry {
  id: string;
  category: FaqCategoryId;
  questionVi: string;
  questionEn: string;
  answerVi: string;
  answerEn: string;
}

export const FAQ_CATEGORIES: readonly FaqCategory[] = [
  { id: "overview", labelVi: "Tổng quan & Pháp lý", labelEn: "Overview & Legal" },
  { id: "drl", labelVi: "Điểm rèn luyện (DRL)", labelEn: "Training Points (DRL)" },
  { id: "content", labelVi: "Tài liệu, Tool & Cơ hội", labelEn: "Materials, Tools & Opportunities" },
  { id: "community", labelVi: "Forum, Hồ sơ & Thông báo", labelEn: "Forum, Profile & Alerts" },
  { id: "safety", labelVi: "Báo cáo & Bảo mật dữ liệu", labelEn: "Reports & Data Privacy" },
  { id: "transparency", labelVi: "Đóng góp & Minh bạch", labelEn: "Donations & Transparency" },
];

export const FAQ_ENTRIES: readonly FaqEntry[] = [
  // 1. Tổng quan & Pháp lý (4)
  {
    id: "official-tdtu",
    category: "overview",
    questionVi: "STP có phải website chính thức của TDTU không?",
    questionEn: "Is STP an official website of Ton Duc Thang University (TDTU)?",
    answerVi:
      "Không. STP (Share Training Points) là dự án cộng đồng độc lập do sinh viên xây dựng và vận hành, không đại diện cho Trường Đại học Tôn Đức Thắng. Logo TDTU chỉ được hiển thị ở kích thước nhỏ để nhận diện bối cảnh cộng đồng sinh viên.",
    answerEn:
      "No. STP (Share Training Points) is an independent student-run community project and does not represent Ton Duc Thang University. The TDTU mark is shown at a small scale solely to indicate the student community context.",
  },
  {
    id: "who-can-join",
    category: "overview",
    questionVi: "Ai có thể tham gia?",
    questionEn: "Who can join STP?",
    answerVi:
      "Sinh viên TDTU và người học quan tâm đều có thể tạo tài khoản miễn phí, xác minh địa chỉ Gmail cá nhân, hoàn tất mã sinh viên/tài khoản mở rộng và đồng ý với Điều khoản cộng đồng để tham gia học tập và chia sẻ.",
    answerEn:
      "TDTU students and interested learners can create a free account, verify their personal Gmail address, complete onboarding with their student ID (or external member ID), and accept the Community Terms to participate.",
  },
  {
    id: "is-it-free",
    category: "overview",
    questionVi: "Sử dụng các tính năng trên STP có mất phí không?",
    questionEn: "Does using STP cost any money?",
    answerVi:
      "Gói Free hoàn toàn miễn phí cho các tính năng cốt lõi như theo dõi điểm rèn luyện, đọc tin tức, đăng bài Forum, gửi tài liệu, mở Tool miễn phí, lưu tối đa 8 mục và nhắn STP AI tối đa 2 lần/ngày. Ngoài ra, thành viên có thể nâng cấp gói Premium (20.000 đ/tháng) để có dấu tick xác thực sau tên, mở khóa Tool Premium, nâng kho lưu lên 30 mục và nhắn STP AI không giới hạn.",
    answerEn:
      "The Free tier is completely free for core features including conduct point tracking, reading news, Forum posts, submitting materials, Free tools, up to 8 saved bookmarks, and 2 STP AI messages per day. Members can optionally upgrade to Premium (20,000 VND/month) for a verified checkmark beside their name, Premium tools access, 30 saved bookmarks, and unlimited STP AI messages.",
  },
  {
    id: "email-vs-student-verification",
    category: "overview",
    questionVi: "Xác minh Gmail và Xác minh sinh viên chính thức khác nhau như thế nào?",
    questionEn: "How is Gmail verification different from official student verification?",
    answerVi:
      "Xác minh Gmail kích hoạt quyền thành viên tiêu chuẩn để bạn sử dụng Forum, DRL và đăng tài liệu. Riêng huy hiệu Sinh viên đã xác minh chỉ được Quản trị viên cấp cao phê duyệt thủ công sau khi đối chiếu mã sinh viên hợp lệ (không áp dụng cho mã tạm EXT-).",
    answerEn:
      "Gmail verification activates standard member access for the Forum, DRL tracking, and material submissions. The official Verified Student badge is granted strictly by Super Administrators after manual review of a valid student ID (never for temporary EXT- IDs).",
  },

  // 2. Điểm rèn luyện (4)
  {
    id: "how-drl-works",
    category: "drl",
    questionVi: "Công cụ theo dõi điểm rèn luyện (DRL) trên STP tính điểm như thế nào?",
    questionEn: "How does the Training Points (DRL) tracker on STP calculate scores?",
    answerVi:
      "Hệ thống chia theo 6 nhóm tiêu chí chuẩn (Học tập, Kỷ luật, Hoạt động, Công dân, Cán bộ lớp/Đoàn Hội và Điểm cộng), mỗi nhóm tối đa 20 điểm và tổng điểm mỗi học kỳ được giới hạn trần ở mức 100 điểm.",
    answerEn:
      "Scores follow six standard criteria (Academics, Discipline, Activities, Civic engagement, Leadership, and Bonus), each capped at 20 points, with the semester total capped at 100 points.",
  },
  {
    id: "drl-sync-school",
    category: "drl",
    questionVi: "Dữ liệu DRL trên STP có tự động cập nhật lên cổng sinh viên của trường không?",
    questionEn: "Does DRL data on STP sync directly to the official TDTU student portal?",
    answerVi:
      "Không. Khu vực DRL trên STP là công cụ cá nhân giúp bạn tự ghi nhận, mô phỏng tiến độ và lưu lịch sử từng học kỳ. Bạn vẫn cần nộp minh chứng và theo dõi điểm chốt chính thức trên hệ thống của nhà trường.",
    answerEn:
      "No. STP's DRL workspace is a personal planning and progress ledger across semesters. Always submit official evidence and verify final scores directly on the university's official student portal.",
  },
  {
    id: "drl-multi-semester",
    category: "drl",
    questionVi: "Tôi có thể lưu nhiều học kỳ và xem lại lịch sử quét/cập nhật DRL không?",
    questionEn: "Can I store multiple semesters and review my DRL history?",
    answerVi:
      "Có. Mỗi bản ghi học kỳ được lưu độc lập kèm điểm thành phần, ghi chú cá nhân và thời điểm đồng bộ. Tài khoản đã xác minh có thể chỉnh sửa hoặc xóa bản ghi học kỳ của riêng mình bất cứ lúc nào.",
    answerEn:
      "Yes. Each semester record is stored separately with category breakdowns, personal notes, and sync timestamps. Verified members can update or delete their own semester entries anytime.",
  },
  {
    id: "ai-assistant-capabilities",
    category: "drl",
    questionVi: "Trợ lý AI trên STP hỗ trợ được những gì?",
    questionEn: "What can the STP AI assistant help with?",
    answerVi:
      "Trợ lý AI hỗ trợ giải đáp cách sử dụng STP, gợi ý cải thiện từng nhóm tiêu chí điểm rèn luyện, tìm kiếm nhanh tin tức/tài liệu/tool đang hiển thị và giải thích quy trình kiểm duyệt theo hạn mức sử dụng hằng ngày.",
    answerEn:
      "The AI assistant helps answer platform questions, suggests improvements across DRL criteria, summarizes published news, tools, and materials within the system, and operates under a fair daily usage quota.",
  },

  // 3. Tài liệu, Công cụ & Cơ hội (5)
  {
    id: "how-to-submit-material",
    category: "content",
    questionVi: "Làm thế nào để đăng tài liệu?",
    questionEn: "How do I submit study materials?",
    answerVi:
      "Sau khi đăng nhập và xác minh email, bạn vào mục Tài liệu, điền tiêu đề, danh mục (Giáo trình, Đề thi & Ôn tập, Slide & Ghi chú...), định dạng, mô tả tóm tắt và liên kết chia sẻ hợp lệ (https://) rồi nhấn gửi duyệt.",
    answerEn:
      "Once signed in with a verified email, open the Materials page, fill in the title, category, format, detailed summary, and a valid https:// resource link, then submit it for moderation.",
  },
  {
    id: "how-materials-moderated",
    category: "content",
    questionVi: "Tài liệu được kiểm duyệt như thế nào?",
    questionEn: "How are submitted materials moderated?",
    answerVi:
      "Mọi tài liệu thành viên gửi lên đều mặc định ở trạng thái Chờ duyệt. Quản trị viên kiểm tra độ rõ ràng của mô tả, tính an toàn của liên kết đích, tránh nội dung vi phạm bản quyền/độc hại trước khi chuyển sang Đã duyệt để hiển thị công khai.",
    answerEn:
      "All member submissions enter a Pending state by default. Administrators review description quality, destination link safety, and copyright/policy compliance before approving them for public listing.",
  },
  {
    id: "why-material-rejected",
    category: "content",
    questionVi: "Vì sao tài liệu của tôi bị từ chối hoặc chưa hiển thị?",
    questionEn: "Why was my material rejected or not shown publicly yet?",
    answerVi:
      "Tài liệu đang chờ kiểm duyệt chỉ hiển thị với chính tác giả và quản trị viên. Nếu bị từ chối (do liên kết lỗi, thiếu mô tả hoặc vi phạm quy định), bạn sẽ thấy lý do ở phần ghi chú duyệt và có thể tạo bản gửi lại hoàn chỉnh hơn.",
    answerEn:
      "Pending materials are visible only to you and administrators. If rejected due to broken links, sparse descriptions, or policy issues, the review note explains why so you can submit an improved entry.",
  },
  {
    id: "suggest-tool-opportunity",
    category: "content",
    questionVi: "Làm sao để đề xuất Tool học tập hoặc cơ hội việc làm, học bổng mới?",
    questionEn: "How can I suggest a new learning Tool or Opportunity?",
    answerVi:
      "Các mục Tool và Kiếm tiền/Cơ hội được quản trị viên xác thực nguồn trước khi đăng để bảo đảm an toàn cho sinh viên. Bạn có thể chia sẻ gợi ý trên Forum hoặc liên hệ ban quản trị kèm liên kết chính thức.",
    answerEn:
      "Tools and Opportunities are vetted by administrators before publication to keep students safe from scams. You can share suggestions on the Forum or send official source links to the admin team.",
  },
  {
    id: "how-bookmarks-work",
    category: "content",
    questionVi: "Tính năng Đánh dấu (Đã lưu) lưu được những gì?",
    questionEn: "What can I save with Bookmarks?",
    answerVi:
      "Bạn có thể lưu bài viết Forum, Tài liệu, Tin tức, Tool và Cơ hội vào danh sách Đã lưu gắn riêng với tài khoản của mình để mở lại nhanh chóng mà không cần tìm kiếm lại từ đầu.",
    answerEn:
      "You can bookmark Forum posts, Materials, News, Tools, and Opportunities to your personal Saved list for quick access across sessions.",
  },

  // 4. Cộng đồng Forum, Hồ sơ & Thông báo (5)
  {
    id: "forum-participation",
    category: "community",
    questionVi: "Ai có quyền đăng bài, bình luận và thả tim trên Forum?",
    questionEn: "Who can create posts, comment, and react on the Forum?",
    answerVi:
      "Thành viên có tài khoản đang hoạt động, đã xác minh email và đã chấp nhận Điều khoản cộng đồng đều có thể đăng bài viết mới, bình luận, thích bài viết và chỉnh sửa/xóa nội dung của chính mình.",
    answerEn:
      "Active members with verified email addresses who have accepted the Community Terms can publish Forum posts, comment, react, and edit or delete their own posts.",
  },
  {
    id: "red-badge-menu",
    category: "community",
    questionVi: "Con số màu đỏ trên thanh menu bên trái có ý nghĩa gì?",
    questionEn: "What do the red count badges on the sidebar menu mean?",
    answerVi:
      "Số trên biểu tượng chuông là thông báo chưa đọc của riêng bạn. Các số đỏ cạnh Forum, Tin tức, Kiếm tiền và Tool cho biết số bài đăng mới xuất hiện kể từ lần gần nhất bạn mở trang đó.",
    answerEn:
      "The count on the notification bell shows your unread alerts. Red circular badges beside Forum, News, Opportunities, and Tools show how many newly published posts arrived since your last visit to each section.",
  },
  {
    id: "edit-profile-visibility",
    category: "community",
    questionVi: "Làm thế nào để đổi tên, ảnh đại diện, ảnh nền hoặc ẩn hồ sơ cá nhân?",
    questionEn: "How do I update my name, avatar, cover image, or profile privacy?",
    answerVi:
      "Bạn có thể đổi tên hiển thị và tiểu sử ở phần chỉnh sửa trên Trang cá nhân hoặc Cài đặt (có giới hạn tần suất để chống spam), đổi ảnh đại diện/ảnh nền trực tiếp trên Trang cá nhân, và bật chế độ Hồ sơ riêng tư khi không muốn người khác xem.",
    answerEn:
      "You can update your display name and bio from your Profile or Settings (rate-limited for anti-abuse), upload avatar/cover photos on your Profile page, and switch visibility to Private at any time.",
  },
  {
    id: "blocking-behavior",
    category: "community",
    questionVi: "Khi tôi chặn (Block) một người dùng thì điều gì xảy ra?",
    questionEn: "What happens when I block another member?",
    answerVi:
      "Hệ thống tự động hủy theo dõi hai chiều giữa hai tài khoản và ngăn người bị chặn xem hồ sơ công khai hoặc gửi tương tác theo dõi đến bạn. Bạn có thể bỏ chặn bất kỳ lúc nào.",
    answerEn:
      "Blocking automatically removes any mutual follow links and prevents the blocked account from viewing your public profile or following you. You can unblock the user whenever you choose.",
  },
  {
    id: "notification-preferences",
    category: "community",
    questionVi: "Làm sao để tắt bớt thông báo lượt thích hoặc bình luận?",
    questionEn: "How can I mute like or comment notifications?",
    answerVi:
      "Vào Cài đặt -> Thông báo để bật hoặc tắt riêng từng loại thông báo (Lượt thích, Bình luận, Theo dõi mới, Thông báo từ quản trị) cũng như tùy chỉnh giao diện Sáng/Tối, ngôn ngữ Việt/Anh và cỡ chữ.",
    answerEn:
      "Open Settings -> Notifications to toggle individual alert categories (Likes, Comments, New followers, Admin announcements), as well as Light/Dark theme, Vietnamese/English locale, and font scale.",
  },

  // 5. Báo cáo & Bảo mật dữ liệu (5)
  {
    id: "how-to-report",
    category: "safety",
    questionVi: "Làm thế nào để báo cáo nội dung vi phạm?",
    questionEn: "How do I report inappropriate or violating content?",
    answerVi:
      "Nhấn nút Báo cáo trên bài viết Forum, bình luận, tài liệu hoặc hồ sơ của người khác, chọn lý do cụ thể (tối thiểu 5 ký tự) và gửi đi. Hệ thống chặn tự báo cáo nội dung của chính mình và chuyển báo cáo đến hàng đợi kiểm duyệt của Quản trị viên.",
    answerEn:
      "Click the Report action on a Forum post, comment, material, or another member's profile and provide a clear reason (at least 5 characters). Reports enter the administrator moderation queue for review.",
  },
  {
    id: "personal-data-usage",
    category: "safety",
    questionVi: "Dữ liệu cá nhân được sử dụng ra sao?",
    questionEn: "How is my personal data used?",
    answerVi:
      "Email, mã sinh viên đầy đủ và lịch sử xác minh được tách riêng vào vùng dữ liệu riêng tư chỉ chủ tài khoản và quản trị viên có quyền truy cập, không hiển thị trên hồ sơ công khai. STP không bán hoặc chia sẻ dữ liệu cá nhân cho bên thứ ba vì mục đích thương mại.",
    answerEn:
      "Your email, full student ID, and verification metadata are isolated in a private collection accessible only to you and authorized administrators—never exposed on public profiles. STP never sells or shares personal data commercially.",
  },
  {
    id: "image-upload-security",
    category: "safety",
    questionVi: "Ảnh tải lên STP có được kiểm tra và bảo vệ quyền riêng tư không?",
    questionEn: "Are uploaded images checked and stripped of metadata?",
    answerVi:
      "Có. Toàn bộ ảnh đại diện, ảnh nền và ảnh đính kèm Forum đều đi qua máy chủ để kiểm tra chữ ký định dạng, áp dụng hạn mức ngày, thay đổi kích thước hợp lý và giải mã/tái mã hóa nhằm loại bỏ dữ liệu ẩn như EXIF vị trí.",
    answerEn:
      "Yes. All avatar, cover, and Forum images pass through server-side signature validation, daily upload quotas, dimension bounding, and full pixel re-encoding to strip hidden EXIF/location metadata.",
  },
  {
    id: "password-and-sessions",
    category: "safety",
    questionVi: "Tôi có thể đổi mật khẩu hoặc đăng xuất tất cả thiết bị từ xa ở đâu?",
    questionEn: "Where can I change my password or revoke all active sessions?",
    answerVi:
      "Trong mục Cài đặt -> Bảo mật, bạn có thể đổi mật khẩu (kèm xác thực mật khẩu hiện tại) hoặc bấm Thu hồi toàn bộ phiên đăng nhập để vô hiệu hóa mọi refresh token đang hoạt động trên các thiết bị khác.",
    answerEn:
      "In Settings -> Security, you can update your password or revoke all active sessions, immediately invalidating refresh tokens across other signed-in devices.",
  },
  {
    id: "delete-account-process",
    category: "safety",
    questionVi: "Nếu tôi muốn xóa vĩnh viễn tài khoản STP thì làm thế nào?",
    questionEn: "How can I permanently delete my STP account?",
    answerVi:
      "Bạn có thể gửi Yêu cầu xóa tài khoản tại cuối trang Cài đặt. Quản trị viên sẽ tiếp nhận, đối soát và thực hiện xóa tài khoản cùng dữ liệu liên quan theo quy trình bảo vệ người dùng.",
    answerEn:
      "Submit an Account Deletion Request at the bottom of the Settings page. Administrators review and process account and associated data removal through the controlled deletion workflow.",
  },

  // 6. Minh bạch đóng góp (3)
  {
    id: "donate-purpose",
    category: "transparency",
    questionVi: "Tiền đóng góp (Donate) được sử dụng vào mục đích gì?",
    questionEn: "What are community donations used for?",
    answerVi:
      "100% số tiền đóng góp được sử dụng để chi trả chi phí duy trì máy chủ, cơ sở dữ liệu Firestore, lưu trữ ảnh, sao lưu bảo mật và tên miền để STP luôn hoạt động ổn định và miễn phí.",
    answerEn:
      "100% of donations go toward server hosting, Firestore database capacity, media storage, automated backups, and domain infrastructure so STP stays reliable and free.",
  },
  {
    id: "monthly-550k-reset",
    category: "transparency",
    questionVi: "Vì sao mục tiêu chi phí 550.000 đ lại tự động về 0 đ mỗi tháng?",
    questionEn: "Why does the 550,000 VND monthly server goal reset to 0 each month?",
    answerVi:
      "550.000 đ là chi phí vận hành máy chủ định kỳ mỗi tháng. Khi bước sang ngày 01 của tháng mới (theo giờ Việt Nam), bộ đếm tiến độ của tháng tự động đặt lại về 0 đ để phản ánh đúng chi phí cần duy trì cho tháng hiện tại, trong khi tổng đã nhận và tổng đã sử dụng lũy kế vẫn được giữ nguyên.",
    answerEn:
      "550,000 VND is STP's recurring monthly server operating cost. At the start of each calendar month (Vietnam time), the monthly progress bar resets automatically to 0 VND to track the new month's hosting cycle, while lifetime cumulative received and spent totals remain preserved.",
  },
  {
    id: "donate-ledger-updates",
    category: "transparency",
    questionVi: "Tổng số tiền nhận được, đã sử dụng và sao kê trên trang About được cập nhật ra sao?",
    questionEn: "How are received, spent, and ledger figures updated on the About page?",
    answerVi:
      "Quản trị viên STP đối soát biến động từ mã MoMo/VietQR và hóa đơn vận hành, sau đó cộng (+) hoặc trừ (−) thủ công trong trang Quản trị Donate. Mọi thay đổi đều ghi vào nhật ký công khai không thể chỉnh sửa và hiển thị ngay tại trang About.",
    answerEn:
      "STP administrators reconcile MoMo/VietQR transfers and infrastructure invoices, then record manual + / − adjustments in the Admin Donate console. Every update appends an immutable public ledger entry shown directly on this About page.",
  },
];
