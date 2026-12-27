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
  // 1. Tổng quan & Pháp lý (18)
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
      "Gói Free hoàn toàn miễn phí cho các tính năng cốt lõi như theo dõi điểm rèn luyện, đọc tin tức, đăng bài Forum, gửi tài liệu, mở Tool miễn phí, lưu tối đa 8 mục và nhắn STP AI tối đa 2 lần/ngày. Ngoài ra, thành viên có thể nâng cấp gói Premium (15.000 đ/tháng) để có dấu tick xác thực sau tên, mở khóa Tool Premium, nâng kho lưu lên 30 mục và nhắn STP AI không giới hạn.",
    answerEn:
      "The Free tier is completely free for core features including conduct point tracking, reading news, Forum posts, submitting materials, Free tools, up to 8 saved bookmarks, and 2 STP AI messages per day. Members can optionally upgrade to Premium (15,000 VND/month) for a verified checkmark beside their name, Premium tools access, 30 saved bookmarks, and unlimited STP AI messages.",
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
  {
    id: "what-is-stp-mission",
    category: "overview",
    questionVi: "Mục tiêu chính khi xây dựng nền tảng STP là gì?",
    questionEn: "What is the main mission of the STP platform?",
    answerVi:
      "STP gom gọn các nhu cầu thiết thực của sinh viên vào một nơi: theo dõi DRL, trao đổi học tập qua Forum, chia sẻ tài liệu đã kiểm duyệt, khám phá công cụ hữu ích và cập nhật học bổng, cuộc thi, việc làm đáng tin cậy.",
    answerEn:
      "STP brings essential student needs into one workspace: tracking conduct points (DRL), discussing courses in the Forum, sharing moderated study materials, discovering useful tools, and finding verified scholarships, competitions, and jobs.",
  },
  {
    id: "who-founded-stp",
    category: "overview",
    questionVi: "Ai là người sáng lập và phát triển dự án STP?",
    questionEn: "Who founded and developed STP?",
    answerVi:
      "STP được sáng lập và phát triển bởi Lý Hoàng Gia Bảo — sinh viên CNTT. Dự án khởi tạo ngày 08/12/2026 và liên tục được cập nhật dựa trên góp ý thực tế từ cộng đồng sinh viên.",
    answerEn:
      "STP was founded and developed by Ly Hoang Gia Bao, an IT student. The platform launched on December 8, 2026 and continues evolving based on student community feedback.",
  },
  {
    id: "guest-vs-member-access",
    category: "overview",
    questionVi: "Khách chưa đăng nhập có thể xem trước những nội dung nào?",
    questionEn: "What can guests preview without signing in?",
    answerVi:
      "Khách có thể xem trang Giới thiệu, FAQ, Điều khoản, Chính sách bảo mật, Xếp hạng cộng đồng và xem trước một số bài đăng công khai trên Forum, Tài liệu, Tin tức, Tool và Cơ hội trước khi đăng nhập để mở toàn bộ.",
    answerEn:
      "Guests can browse About, FAQ, Terms, Privacy Policy, Ranking, and preview a limited set of published entries across Forum, Materials, News, Tools, and Opportunities before signing in for full access.",
  },
  {
    id: "member-id-meaning",
    category: "overview",
    questionVi: "Mã thành viên 6 chữ số (#000001) dùng để làm gì?",
    questionEn: "What is the 6-digit Member ID (#000001) used for?",
    answerVi:
      "Mã thành viên là định danh công khai duy nhất được cấp theo thứ tự đăng ký. Nó dùng làm đường dẫn hồ sơ cá nhân (/profile/000001), nội dung chuyển khoản khi nâng cấp Premium và giúp quản trị viên tra cứu hỗ trợ nhanh mà không lộ email.",
    answerEn:
      "Your Member ID is a unique sequential public identifier assigned at onboarding. It powers your profile URL (/profile/000001), Premium transfer notes, and quick admin support lookups without exposing your email.",
  },
  {
    id: "premium-upgrade-how",
    category: "overview",
    questionVi: "Làm thế nào để nâng cấp tài khoản lên STP Premium?",
    questionEn: "How do I upgrade my account to STP Premium?",
    answerVi:
      "Bạn vào trang Nâng cấp (/upgrade), quét mã MoMo VietQR với số tiền 15.000 đ kèm đúng nội dung chuyển khoản chứa Mã thành viên rồi nhấn gửi xác nhận. Quản trị viên sẽ kiểm tra và duyệt nâng hạng cho tài khoản của bạn.",
    answerEn:
      "Visit the Upgrade page (/upgrade), scan the MoMo VietQR code for 15,000 VND with the exact transfer note containing your Member ID, and submit your confirmation request for administrator approval.",
  },
  {
    id: "premium-benefits-summary",
    category: "overview",
    questionVi: "Gói Premium gồm những quyền lợi cụ thể nào?",
    questionEn: "What specific benefits does STP Premium include?",
    answerVi:
      "Thành viên Premium được hiển thị tích xanh cạnh tên, mở khóa toàn bộ Tool gắn nhãn Premium, nâng giới hạn Đã lưu từ 8 lên 30 mục và trò chuyện với trợ lý STP AI không giới hạn lượt mỗi ngày.",
    answerEn:
      "Premium members receive a blue verified tick beside their name, full access to Premium-tagged tools, an expanded bookmark quota from 8 to 30 items, and unlimited daily STP AI messages.",
  },
  {
    id: "redeem-code-how",
    category: "overview",
    questionVi: "Làm cách nào để nhập mã Redeem code nhận thưởng?",
    questionEn: "How do I redeem a code for rewards?",
    answerVi:
      "Mở trang Cài đặt → mục Redeem code, nhập chính xác mã thưởng (tối đa 15 ký tự chữ hoa, số, dấu - hoặc _) rồi nhấn Nhận thưởng. Mỗi tài khoản chỉ nhập 1 lần cho mỗi mã khi mã còn hạn và còn slot.",
    answerEn:
      "Open Settings → Redeem code, enter your code (up to 15 uppercase letters, digits, '-' or '_'), and click Redeem. Each account can use a given code once while it remains active, unexpired, and has open slots.",
  },
  {
    id: "redeem-code-expiry",
    category: "overview",
    questionVi: "Khi hết thời gian Premium từ Redeem code thì tài khoản ra sao?",
    questionEn: "What happens when timed Premium from a redeem code expires?",
    answerVi:
      "Hệ thống tự động chuyển tài khoản về gói Free ngay khi hết hạn: lượt AI quay về 2 lượt/ngày, kho Đã lưu tối đa 8 mục mới, tạm khóa Tool Premium và gỡ tích xanh trên hồ sơ. Dữ liệu học tập và bài viết của bạn không bị mất.",
    answerEn:
      "Your account automatically returns to Free when the period ends: AI quota resets to 2/day, new bookmarks are capped at 8, Premium tools lock, and the blue tick clears. None of your posts or records are deleted.",
  },
  {
    id: "redeem-code-stacking",
    category: "overview",
    questionVi: "Tôi đang có Premium có thời hạn, nhập thêm code mới có bị mất ngày cũ không?",
    questionEn: "If I already have timed Premium, does redeeming another code overwrite it?",
    answerVi:
      "Không. Nếu bạn đang có gói Premium có thời hạn còn hiệu lực, thời gian của mã mới sẽ được cộng dồn tiếp sau ngày hết hạn hiện tại. Riêng tài khoản đang có Premium không giới hạn thì không cần nhập thêm mã thời hạn.",
    answerEn:
      "No. Active timed Premium stacks automatically by adding the new code's duration onto your current expiration date. Accounts with unlimited Premium do not need timed codes.",
  },
  {
    id: "google-login-supported",
    category: "overview",
    questionVi: "Tôi có thể đăng nhập STP bằng tài khoản Google không?",
    questionEn: "Can I sign in to STP using a Google account?",
    answerVi:
      "Có. Bạn có thể đăng ký và đăng nhập nhanh bằng tài khoản Google hoặc bằng email và mật khẩu. Tài khoản Google đã xác thực sẵn sẽ chuyển thẳng vào bước hoàn tất hồ sơ thành viên.",
    answerEn:
      "Yes. You can sign in quickly with Google or with email and password. Verified Google accounts proceed directly to member profile onboarding.",
  },
  {
    id: "supported-languages",
    category: "overview",
    questionVi: "STP có hỗ trợ giao diện tiếng Anh không?",
    questionEn: "Does STP support an English interface?",
    answerVi:
      "Có. Bạn có thể chuyển đổi giữa Tiếng Việt và English tại thanh tiêu đề hoặc trong Cài đặt → Trải nghiệm → Ngôn ngữ. Bài viết và tài liệu do thành viên đăng vẫn giữ nguyên ngôn ngữ gốc.",
    answerEn:
      "Yes. You can switch between Vietnamese and English from the top bar or in Settings → Experience → Language. User-submitted posts and materials remain in their original language.",
  },
  {
    id: "dark-mode-support",
    category: "overview",
    questionVi: "Tôi có thể bật chế độ tối (Dark mode) ở đâu?",
    questionEn: "Where can I enable Dark mode?",
    answerVi:
      "Bạn vào Cài đặt → Trải nghiệm → Chủ đề và chọn Sáng, Tối hoặc Theo hệ thống. Tùy chọn được đồng bộ vào tài khoản để giữ nguyên khi bạn đăng nhập trên thiết bị khác.",
    answerEn:
      "Go to Settings → Experience → Theme and pick Light, Dark, or System. The preference syncs to your account across devices.",
  },
  {
    id: "mobile-usage",
    category: "overview",
    questionVi: "STP có dùng tốt trên điện thoại không?",
    questionEn: "Does STP work smoothly on mobile phones?",
    answerVi:
      "Có. Giao diện STP được tối ưu đáp ứng cho cả máy tính, máy tính bảng và điện thoại. Bạn còn có thể chỉnh cỡ chữ (Nhỏ/Mặc định/Lớn) và chế độ hiển thị gọn trong Cài đặt → Trải nghiệm.",
    answerEn:
      "Yes. STP is responsive across desktop, tablet, and mobile screens. You can also adjust text size and compact layout under Settings → Experience.",
  },
  {
    id: "terms-updates",
    category: "overview",
    questionVi: "Điều khoản sử dụng và Chính sách bảo mật có thể thay đổi không?",
    questionEn: "Can the Terms of Service and Privacy Policy change over time?",
    answerVi:
      "Có. Khi nền tảng bổ sung tính năng hoặc cập nhật quy định an toàn, phiên bản Điều khoản mới sẽ được đăng tại trang /terms và /privacy. Khi có thay đổi quan trọng, ban quản trị sẽ thông báo qua hệ thống.",
    answerEn:
      "Yes. As features evolve or safety policies improve, updated versions are published at /terms and /privacy. Major updates are announced via platform notifications.",
  },

  // 2. Điểm rèn luyện (DRL) (16)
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
  {
    id: "drl-classification-tiers",
    category: "drl",
    questionVi: "Thang xếp loại điểm rèn luyện trên STP được chia như thế nào?",
    questionEn: "How are DRL score classification tiers defined on STP?",
    answerVi:
      "Theo cẩm nang sinh viên TDTU: 90–100 là Xuất sắc, 80–89 là Tốt, 65–79 là Khá, 50–64 là Trung bình, 35–49 là Yếu và dưới 35 điểm là Kém.",
    answerEn:
      "Following the TDTU student handbook: 90–100 is Excellent, 80–89 Good, 65–79 Fair, 50–64 Average, 35–49 Weak, and below 35 Poor.",
  },
  {
    id: "drl-category-cap",
    category: "drl",
    questionVi: "Vì sao nhập trên 20 điểm ở một mục DRL thì hệ thống tự giới hạn lại?",
    questionEn: "Why does STP cap each DRL category at 20 points?",
    answerVi:
      "Mỗi nhóm tiêu chí trong khung chấm trên STP có mức trần 20 điểm và tổng điểm cả học kỳ tối đa 100 điểm để phản ánh sát cấu trúc rèn luyện và tránh nhập nhầm số quá lớn.",
    answerEn:
      "Each criterion group is capped at 20 points and the semester total at 100 points to keep tracking realistic and prevent accidental input typos.",
  },
  {
    id: "drl-who-sees-scores",
    category: "drl",
    questionVi: "Thành viên khác có xem được điểm rèn luyện của tôi không?",
    questionEn: "Can other members view my personal DRL scores?",
    answerVi:
      "Không. Bản ghi DRL của bạn hoàn toàn riêng tư và chỉ chính tài khoản của bạn mới có quyền đọc, sửa hoặc xóa trên Firestore.",
    answerEn:
      "No. Your DRL records are completely private and accessible only to your own authenticated account.",
  },
  {
    id: "drl-delete-semester",
    category: "drl",
    questionVi: "Nếu tôi tạo nhầm một học kỳ DRL thì có xóa được không?",
    questionEn: "Can I delete a semester entry I created by mistake?",
    answerVi:
      "Có. Bạn mở bản ghi học kỳ cần gỡ trong trang Điểm rèn luyện (/drl) và nhấn xóa. Thao tác này chỉ xóa bản ghi học kỳ đó, không ảnh hưởng các kỳ còn lại.",
    answerEn:
      "Yes. Select the semester record on the DRL page (/drl) and delete it. Other saved semesters remain untouched.",
  },
  {
    id: "drl-edit-notes",
    category: "drl",
    questionVi: "Tôi có thể ghi chú tên hoạt động hoặc minh chứng kèm điểm DRL không?",
    questionEn: "Can I add notes about activities or evidence to my DRL records?",
    answerVi:
      "Có. Mỗi bản ghi học kỳ đều có ô ghi chú giúp bạn nhắc lại các hoạt động đã tham gia, ngày cấp giấy chứng nhận hoặc mục cần bổ sung trước kỳ xét điểm.",
    answerEn:
      "Yes. Each semester record includes a notes field where you can track activities attended, certificate dates, or items pending submission.",
  },
  {
    id: "drl-reach-good-tier",
    category: "drl",
    questionVi: "Làm sao để cải thiện nhanh điểm rèn luyện lên mức Tốt hoặc Xuất sắc?",
    questionEn: "How can I quickly boost my DRL score toward Good or Excellent?",
    answerVi:
      "Bạn nên ưu tiên các nhóm dễ tích lũy đều như tham gia sinh hoạt chuyên đề, hiến máu/tình nguyện cộng đồng, hoàn thành khảo sát đúng hạn, giữ ý thức kỷ luật và đảm bảo điểm học tập ổn định từ đầu kỳ.",
    answerEn:
      "Focus on consistent points: attend faculty seminars, join volunteer or blood-donation drives, complete required surveys on time, maintain clean discipline records, and keep steady academic performance.",
  },
  {
    id: "drl-ai-daily-limit",
    category: "drl",
    questionVi: "Trợ lý STP AI giới hạn bao nhiêu lượt hỏi mỗi ngày?",
    questionEn: "How many daily messages are allowed with STP AI?",
    answerVi:
      "Tài khoản Free được nhắn tối đa 2 lượt/ngày. Tài khoản Premium và Quản trị viên không bị giới hạn lượt hỏi mỗi ngày (vẫn áp dụng cơ chế chống spam nhanh).",
    answerEn:
      "Free accounts get 2 messages per day. Premium accounts and administrators have unlimited daily messages (standard anti-spam rate limiting still applies).",
  },
  {
    id: "drl-ai-reset-time",
    category: "drl",
    questionVi: "Lượt nhắn STP AI miễn phí được đặt lại khi nào?",
    questionEn: "When does the free daily STP AI quota reset?",
    answerVi:
      "Hạn mức 2 lượt/ngày được đặt lại theo ngày mới trên máy chủ. Khi hết lượt trong ngày, bạn có thể quay lại vào ngày hôm sau hoặc nâng cấp Premium để dùng không giới hạn.",
    answerEn:
      "The 2-message daily allowance resets on the next server calendar day. You can return tomorrow or upgrade to Premium for unlimited access.",
  },
  {
    id: "drl-ai-accuracy",
    category: "drl",
    questionVi: "Câu trả lời của STP AI có thay thế quy chế chính thức của TDTU không?",
    questionEn: "Do STP AI answers replace official TDTU regulations?",
    answerVi:
      "Không. Câu trả lời của AI chỉ mang tính tham khảo nhanh và định hướng. Với các mốc thời gian, quy chế xét học bổng hoặc cộng điểm cụ thể, bạn luôn kiểm tra thông báo từ Phòng CTSV và khoa quản lý.",
    answerEn:
      "No. AI answers are strictly for quick reference. Always confirm official deadlines, scholarship criteria, and point rules with Student Affairs (CTSV) and your faculty.",
  },
  {
    id: "drl-ai-model",
    category: "drl",
    questionVi: "Trợ lý STP AI vận hành trên công nghệ nào?",
    questionEn: "What powers the STP AI assistant?",
    answerVi:
      "STP AI chạy qua API máy chủ bảo mật kết nối tới Groq AI, giúp phản hồi nhanh và không lộ khóa API về phía trình duyệt của người dùng.",
    answerEn:
      "STP AI runs through a secure server-side proxy connected to Groq AI, keeping responses fast and API credentials completely hidden from the browser.",
  },
  {
    id: "drl-missing-activity",
    category: "drl",
    questionVi: "Nếu tôi tham gia hoạt động nhưng chưa được cộng điểm thì nên làm gì?",
    questionEn: "What should I do if an activity I attended is missing points?",
    answerVi:
      "Hãy lưu lại minh chứng (ảnh điểm danh, giấy chứng nhận, email xác nhận) và ghi chú vào bản ghi DRL trên STP, sau đó phản hồi đúng thời hạn khi trường mở đợt rà soát khiếu nại điểm rèn luyện.",
    answerEn:
      "Keep your proof (check-in photo, certificate, or confirmation email), note it in your STP DRL tracker, and submit a formal appeal during the university's official review window.",
  },
  {
    id: "drl-semester-format",
    category: "drl",
    questionVi: "Nên đặt tên học kỳ DRL như thế nào cho dễ quản lý?",
    questionEn: "How should I name my DRL semester entries?",
    answerVi:
      "Bạn nên đặt thống nhất theo mẫu năm học và học kỳ, ví dụ: HK1 2025-2026, HK2 2025-2026 hoặc HK Hè 2026 để dễ lọc và so sánh tiến độ qua từng năm.",
    answerEn:
      "Use a consistent academic-year naming format such as HK1 2025-2026, HK2 2025-2026, or Summer 2026 so semesters sort clearly over time.",
  },

  // 3. Tài liệu, Tool & Cơ hội (18)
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
  {
    id: "bookmark-limits",
    category: "content",
    questionVi: "Giới hạn số lượng mục Đã lưu của Free và Premium là bao nhiêu?",
    questionEn: "What are the bookmark limits for Free vs Premium?",
    answerVi:
      "Thành viên Free có thể lưu tối đa 8 mục cùng lúc. Thành viên Premium được mở rộng lên tối đa 30 mục. Bạn có thể bỏ lưu mục cũ bất cứ lúc nào để thêm mục mới.",
    answerEn:
      "Free members can save up to 8 bookmarks at once. Premium members can save up to 30. You can remove old bookmarks anytime to free up space.",
  },
  {
    id: "material-allowed-links",
    category: "content",
    questionVi: "Những loại liên kết tài liệu nào được chấp nhận khi gửi duyệt?",
    questionEn: "Which link types are accepted for material submissions?",
    answerVi:
      "Hệ thống chỉ chấp nhận liên kết an toàn bắt đầu bằng https:// hoặc http:// dẫn tới nguồn hợp lệ như Google Drive, OneDrive, GitHub hoặc website học liệu chính thống, đồng thời nên mở quyền xem công khai cho người có link.",
    answerEn:
      "Only valid https:// or http:// links pointing to legitimate hosts such as Google Drive, OneDrive, GitHub, or official course sites are accepted. Make sure link-sharing view permissions are enabled.",
  },
  {
    id: "material-edit-after-approval",
    category: "content",
    questionVi: "Tôi có thể sửa hoặc xóa tài liệu mình đã gửi không?",
    questionEn: "Can I edit or delete a material I submitted?",
    answerVi:
      "Bạn có thể xóa tài liệu của chính mình bất cứ lúc nào. Nếu cần chỉnh sửa lại liên kết hoặc mô tả của tài liệu đang chờ/đã duyệt, bạn có thể cập nhật khi trạng thái còn cho phép hoặc gỡ đi gửi lại để quản trị viên duyệt lại an toàn.",
    answerEn:
      "You can delete your own submitted material anytime. If you need to update a published link or description significantly, you can edit allowed fields or resubmit so admins can re-verify safety.",
  },
  {
    id: "material-ranking-points",
    category: "content",
    questionVi: "Tài liệu chưa được duyệt có được cộng điểm xếp hạng đóng góp không?",
    questionEn: "Do pending materials count toward the contribution ranking?",
    answerVi:
      "Không. Bảng xếp hạng đóng góp (/ranking) chỉ tính các bài Forum đã đăng công khai và tài liệu đã được quản trị viên phê duyệt để đảm bảo công bằng.",
    answerEn:
      "No. The community ranking (/ranking) counts only published Forum posts and admin-approved materials to keep scoring fair.",
  },
  {
    id: "tool-free-vs-premium",
    category: "content",
    questionVi: "Tool miễn phí và Tool Premium khác nhau ở điểm nào?",
    questionEn: "How do Free tools differ from Premium tools?",
    answerVi:
      "Tool miễn phí mở trực tiếp cho tất cả thành viên. Tool gắn nhãn Premium có liên kết đích được bảo vệ trên máy chủ và chỉ tài khoản Premium còn hiệu lực hoặc Quản trị viên mới mở khóa được.",
    answerEn:
      "Free tools open directly for all members. Premium-tagged tools store their destination links securely and unlock only for active Premium members or administrators.",
  },
  {
    id: "opportunity-income-format",
    category: "content",
    questionVi: "Mức tiền thu nhập trên trang Kiếm tiền & cơ hội mang ý nghĩa gì?",
    questionEn: "What do the income figures on the Opportunities page represent?",
    answerVi:
      "Mức tiền hiển thị theo dạng ước tính như \"Khoảng 32.000đ / giờ\" hoặc \"Khoảng 2 dollar / giờ\" dựa trên thông tin công bố từ nguồn tuyển dụng. Bạn nên trao đổi kỹ mức thù lao thực tế khi ứng tuyển.",
    answerEn:
      "Amounts are shown as estimates such as 'Khoảng 32.000đ / giờ' or 'Khoảng 2 dollar / giờ' based on the published listing. Always confirm final compensation directly with the recruiter.",
  },
  {
    id: "opportunity-no-deadline",
    category: "content",
    questionVi: "Bài đăng ghi \"Hạn: không có\" nghĩa là gì?",
    questionEn: "What does 'Deadline: none' on an opportunity post mean?",
    answerVi:
      "Nghĩa là ban quản trị chưa ghi nhận hạn chót cụ thể từ nguồn gốc (có thể tuyển liên tục đến khi đủ người). Bạn nên bấm vào nguồn chính thức để kiểm tra tình trạng nhận hồ sơ mới nhất.",
    answerEn:
      "It means no fixed deadline was listed on the original source (often rolling recruitment). Click the official source link to verify whether applications remain open.",
  },
  {
    id: "opportunity-more-page",
    category: "content",
    questionVi: "Dòng chữ đỏ cuối bài cơ hội dẫn đến đâu?",
    questionEn: "Where does the red link at the bottom of an opportunity post lead?",
    answerVi:
      "Dòng \"Nếu bạn muốn biết thêm chi tiết thì ấn vào đây\" mở ra trang riêng (/opportunities/more?post=...) chứa mô tả mở rộng, hình ảnh đính kèm và liên kết nguồn chính thức để bạn đọc dễ hơn và dễ chia sẻ.",
    answerEn:
      "It opens a dedicated detail page (/opportunities/more?post=...) containing extended notes, attached images, and official links for easier reading and sharing.",
  },
  {
    id: "opportunity-scam-warning",
    category: "content",
    questionVi: "Cần lưu ý gì để tránh lừa đảo khi xem tin việc làm thêm?",
    questionEn: "How can I avoid scams when browsing part-time job listings?",
    answerVi:
      "Tuyệt đối không chuyển tiền đặt cọc, phí làm thẻ, mã OTP hay ảnh giấy tờ nhạy cảm cho nhà tuyển dụng chưa xác minh. Nếu thấy tin có dấu hiệu bất thường trên STP, hãy bấm Báo cáo ngay.",
    answerEn:
      "Never send deposits, onboarding fees, OTP codes, or sensitive ID photos to unverified recruiters. Report any suspicious listing immediately using the Report button.",
  },
  {
    id: "opportunity-copy-link",
    category: "content",
    questionVi: "Tôi có thể chia sẻ riêng 1 bài cơ hội cho bạn bè không?",
    questionEn: "Can I share a direct link to a single opportunity post?",
    answerVi:
      "Có. Khi mở bài cơ hội hoặc trang Xem thêm chi tiết, bạn bấm nút Sao chép liên kết để gửi đúng bài đó cho bạn bè qua tin nhắn.",
    answerEn:
      "Yes. Open the opportunity detail modal or the more-details page and click Copy link to share that exact post.",
  },
  {
    id: "news-section-purpose",
    category: "content",
    questionVi: "Mục Tin tức trên STP cập nhật những thông tin gì?",
    questionEn: "What kind of updates are posted in the News section?",
    answerVi:
      "Trang Tin tức tổng hợp thông báo học vụ đáng chú ý, lịch sự kiện sinh viên, bản tin cộng đồng và các cập nhật tính năng mới của nền tảng STP do quản trị viên biên tập.",
    answerEn:
      "News gathers notable academic announcements, student events, community highlights, and STP platform updates curated by administrators.",
  },
  {
    id: "search-vietnamese-accents",
    category: "content",
    questionVi: "Tìm kiếm trên STP có cần gõ đúng dấu tiếng Việt không?",
    questionEn: "Do I need Vietnamese diacritics when searching on STP?",
    answerVi:
      "Không bắt buộc. Bộ tìm kiếm đã chuẩn hóa tiếng Việt không dấu, nên bạn gõ \"tai lieu\", \"hoc bong\" hay \"giang vien\" vẫn tìm được bài viết phù hợp.",
    answerEn:
      "No. Search normalization ignores Vietnamese diacritics, so typing queries without accents still returns matching posts and resources.",
  },
  {
    id: "opportunity-rich-text",
    category: "content",
    questionVi: "Vì sao mô tả chi tiết cơ hội có chữ in đậm và in nghiêng?",
    questionEn: "Why do opportunity details show bold and italic formatting?",
    answerVi:
      "Trình soạn thảo hỗ trợ an toàn hai thẻ định dạng cơ bản là chữ đậm và chữ nghiêng (mọi mã HTML lạ đều bị chặn để chống chèn mã độc) giúp nội dung dài dễ đọc hơn.",
    answerEn:
      "The formatter safely renders basic bold and italic emphasis while stripping all unsafe HTML tags so long posts stay readable and secure.",
  },

  // 4. Forum, Hồ sơ & Thông báo (18)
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
      "Bạn có thể đổi tên hiển thị và tiểu sử trên Trang cá nhân hoặc Cài đặt (có giới hạn tần suất để chống spam), đổi ảnh đại diện/ảnh nền trên Trang cá nhân, và bật chế độ Chỉ mình tôi trong Cài đặt → Trải nghiệm → Hiển thị hồ sơ.",
    answerEn:
      "You can edit your display name and bio on your Profile or Settings (rate-limited against spam), upload avatar/cover images on your Profile, and switch visibility to Only me in Settings → Experience → Profile visibility.",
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
      "Vào Cài đặt → Trải nghiệm để bật hoặc tắt riêng từng loại thông báo (Người theo dõi mới, Lượt thích, Bình luận, Thông báo hệ thống STP) cũng như tùy chỉnh chủ đề Sáng/Tối, ngôn ngữ Việt/Anh và cỡ chữ.",
    answerEn:
      "Open Settings → Experience to toggle individual alert categories (New followers, Likes, Comments, STP announcements), along with theme, language, profile privacy, and text size.",
  },
  {
    id: "forum-attach-image",
    category: "community",
    questionVi: "Tôi có thể đính kèm ảnh vào bài đăng Forum không?",
    questionEn: "Can I attach images to Forum posts?",
    answerVi:
      "Có. Bạn có thể tải ảnh JPG, PNG hoặc WebP đúng giới hạn dung lượng. Ảnh được kiểm tra chữ ký định dạng và xóa dữ liệu ẩn EXIF trước khi lưu để bảo vệ riêng tư.",
    answerEn:
      "Yes. You can attach JPG, PNG, or WebP images within the size limit. Images are signature-checked and stripped of EXIF metadata before storage.",
  },
  {
    id: "forum-reply-nested",
    category: "community",
    questionVi: "Forum có hỗ trợ trả lời trực tiếp dưới một bình luận không?",
    questionEn: "Does the Forum support replying directly to a comment?",
    answerVi:
      "Có. Bạn có thể nhấn Trả lời trên bất kỳ bình luận nào để gắn thẻ đúng người và giữ luồng thảo luận mạch lạc, dễ theo dõi.",
    answerEn:
      "Yes. Click Reply on any comment to keep threaded conversations clear and notify the member you answered.",
  },
  {
    id: "forum-edit-delete",
    category: "community",
    questionVi: "Tôi có sửa hoặc xóa được bài viết và bình luận Forum của mình không?",
    questionEn: "Can I edit or delete my own Forum posts and comments?",
    answerVi:
      "Có. Chủ bài viết có quyền chỉnh sửa tiêu đề, nội dung, danh mục hoặc xóa bài đăng (miễn bài chưa bị lưu trữ) và sửa/xóa bình luận của chính mình.",
    answerEn:
      "Yes. Authors can edit titles, text, categories, or delete their own posts (unless archived), as well as edit or delete their own comments.",
  },
  {
    id: "forum-sort-options",
    category: "community",
    questionVi: "Có thể sắp xếp bài đăng Forum theo tiêu chí nào?",
    questionEn: "How can I sort Forum posts?",
    answerVi:
      "Bạn có thể lọc theo danh mục chủ đề, tìm kiếm theo từ khóa và chọn thứ tự Mới nhất, Cũ nhất hoặc Tương tác gần đây để theo dõi các chủ đề sôi nổi.",
    answerEn:
      "You can filter by category, search by keyword, and sort by newest, oldest, or recent interaction.",
  },
  {
    id: "ranking-formula",
    category: "community",
    questionVi: "Bảng xếp hạng đóng góp (/ranking) tính điểm như thế nào?",
    questionEn: "How is the contribution ranking (/ranking) score calculated?",
    answerVi:
      "Bảng xếp hạng dựa trên tổng hợp bài viết Forum đã xuất bản và tài liệu đã được quản trị viên duyệt. Đây là chỉ số ghi nhận đóng góp cộng đồng trên STP, không phải điểm rèn luyện chính thức của TDTU.",
    answerEn:
      "Ranking combines published Forum posts and admin-approved materials. It celebrates community participation on STP and is not an official TDTU training-points score.",
  },
  {
    id: "follow-members",
    category: "community",
    questionVi: "Theo dõi (Follow) thành viên khác có lợi ích gì?",
    questionEn: "What does following another member do?",
    answerVi:
      "Bạn có thể dễ dàng truy cập lại hồ sơ của những bạn đóng góp tài liệu/bài viết hay từ danh sách Đang theo dõi trên Trang cá nhân của mình.",
    answerEn:
      "Following lets you keep track of helpful contributors and revisit their profiles from your Following tab.",
  },
  {
    id: "blue-tick-meaning",
    category: "community",
    questionVi: "Dấu tick xanh sau tên thành viên mang ý nghĩa gì?",
    questionEn: "What does the blue checkmark beside a member's name mean?",
    answerVi:
      "Dấu tick xanh đánh dấu tài khoản đang có gói STP Premium còn hiệu lực. Lưu ý huy hiệu này khác với nhãn \"Đã xác minh sinh viên\" (dành cho thành viên đã được Super Admin đối chiếu MSSV).",
    answerEn:
      "The blue checkmark indicates an active STP Premium membership. It is separate from the 'Verified Student' badge, which confirms manual student ID review by a Super Admin.",
  },
  {
    id: "profile-username-change",
    category: "community",
    questionVi: "Tôi có thể đổi username sau khi đã đăng ký không?",
    questionEn: "Can I change my username after registering?",
    answerVi:
      "Hiện username được cố định sau khi hoàn tất đăng ký để tránh giả mạo danh tính và giữ ổn định định danh thành viên. Bạn vẫn có thể đổi Tên hiển thị bất kỳ lúc nào (có giới hạn tần suất).",
    answerEn:
      "Usernames are locked after registration to prevent impersonation and keep member identity stable. You can still update your Display Name (subject to rate limits).",
  },
  {
    id: "profile-private-effect",
    category: "community",
    questionVi: "Khi bật Hồ sơ riêng tư thì người khác nhìn thấy gì?",
    questionEn: "What do other users see when my profile is set to Private?",
    answerVi:
      "Thành viên khác không thể xem tiểu sử, danh sách bài viết hay thông tin chi tiết trên trang hồ sơ của bạn; chỉ bạn và quản trị viên có quyền truy cập.",
    answerEn:
      "Other members cannot view your bio, activity lists, or profile details; only you and authorized administrators can access them.",
  },
  {
    id: "notifications-mark-read",
    category: "community",
    questionVi: "Làm sao để đánh dấu đã đọc toàn bộ thông báo?",
    questionEn: "How can I mark all notifications as read?",
    answerVi:
      "Mở trang Thông báo (/notifications) và nhấn nút Đánh dấu tất cả đã đọc để xóa con số màu đỏ trên biểu tượng chuông.",
    answerEn:
      "Open the Notifications page (/notifications) and click Mark all as read to clear the unread bell badge.",
  },
  {
    id: "reduced-motion-setting",
    category: "community",
    questionVi: "Tùy chọn Giảm hiệu ứng chuyển động có tác dụng gì?",
    questionEn: "What does the Reduce motion setting do?",
    answerVi:
      "Khi bật tại Cài đặt → Trải nghiệm, STP sẽ hạn chế các hiệu ứng trượt, phóng to và chuyển cảnh để tiết kiệm pin hoặc dễ nhìn hơn với người nhạy cảm chuyển động.",
    answerEn:
      "Enabled in Settings → Experience, it minimizes slide, zoom, and transition animations for better comfort and battery life.",
  },
  {
    id: "compact-mode-setting",
    category: "community",
    questionVi: "Chế độ hiển thị gọn khác gì chế độ mặc định?",
    questionEn: "How is Compact layout different from the default layout?",
    answerVi:
      "Chế độ hiển thị gọn thu nhỏ khoảng cách giữa các thẻ và dòng nội dung để bạn quan sát được nhiều bài viết, tài liệu hơn trên cùng một màn hình.",
    answerEn:
      "Compact layout tightens padding and gaps between cards so you can scan more posts and items at once.",
  },
  {
    id: "find-member-by-id",
    category: "community",
    questionVi: "Làm sao để mở nhanh hồ sơ của một bạn khi biết Mã thành viên?",
    questionEn: "How do I quickly open a member's profile using their Member ID?",
    answerVi:
      "Bạn có thể truy cập trực tiếp đường dẫn /profile/<mã 6 chữ số>, ví dụ /profile/000001, hoặc tìm theo mã ID trong ô tra cứu hồ sơ (chỉ hiển thị với thành viên đã đăng nhập nếu hồ sơ không riêng tư).",
    answerEn:
      "Navigate directly to /profile/<6-digit-id> (for example /profile/000001) or look up the ID if you are signed in and the profile is not set to Private.",
  },

  // 5. Báo cáo & Bảo mật dữ liệu (18)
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
      "Trong mục Cài đặt → Tài khoản, bạn có thể đổi mật khẩu hoặc bấm Đăng xuất mọi thiết bị (có bước nhập mật khẩu xác nhận đối với tài khoản email/mật khẩu) để vô hiệu hóa toàn bộ phiên đăng nhập trên thiết bị khác.",
    answerEn:
      "In Settings → Account, you can update your password or sign out from all devices (requiring password confirmation for password-based accounts) to invalidate active sessions elsewhere.",
  },
  {
    id: "delete-account-process",
    category: "safety",
    questionVi: "Nếu tôi muốn xóa vĩnh viễn tài khoản STP thì làm thế nào?",
    questionEn: "How can I permanently delete my STP account?",
    answerVi:
      "Trong Cài đặt → Tài khoản → Yêu cầu xóa tài khoản, bạn nhập chính xác cụm DELETE MY ACCOUNT và xác nhận mật khẩu hiện tại (nếu dùng đăng nhập email/mật khẩu) để gửi yêu cầu xử lý.",
    answerEn:
      "Under Settings → Account → Delete account, type DELETE MY ACCOUNT and confirm with your current password (for password-based accounts) to submit your deletion request.",
  },
  {
    id: "forgot-password",
    category: "safety",
    questionVi: "Tôi quên mật khẩu đăng nhập thì lấy lại bằng cách nào?",
    questionEn: "How do I recover a forgotten password?",
    answerVi:
      "Tại màn hình Đăng nhập (/login), chọn Quên mật khẩu và nhập email đã đăng ký. Hệ thống sẽ gửi liên kết đặt lại mật khẩu an toàn về hộp thư của bạn.",
    answerEn:
      "On the Login page (/login), choose Forgot password and enter your registered email to receive a secure password reset link.",
  },
  {
    id: "password-strength-rule",
    category: "safety",
    questionVi: "Mật khẩu mới trên STP cần đạt yêu cầu gì?",
    questionEn: "What are the password requirements on STP?",
    answerVi:
      "Mật khẩu nên dài tối thiểu 10 ký tự, kết hợp chữ hoa, chữ thường, số và ký tự đặc biệt, đồng thời không dùng lại mật khẩu tài khoản trường hoặc ngân hàng.",
    answerEn:
      "Passwords must be at least 10 characters long. Use a mix of upper/lowercase letters, numbers, and symbols, and avoid reusing school or banking passwords.",
  },
  {
    id: "signed-image-links",
    category: "safety",
    questionVi: "Vì sao liên kết ảnh hồ sơ và Forum thỉnh thoảng tự làm mới?",
    questionEn: "Why do profile and Forum image URLs periodically refresh?",
    answerVi:
      "STP dùng liên kết ký số có thời hạn ngắn sau khi máy chủ kiểm tra quyền truy cập để tránh người ngoài sao chép link ảnh riêng tư phát tán ra bên ngoài.",
    answerEn:
      "STP serves protected images via short-lived signed links after verifying access permissions so private images cannot be leaked via permanent URLs.",
  },
  {
    id: "student-id-masked",
    category: "safety",
    questionVi: "Mã sinh viên của tôi có hiển thị đầy đủ trên trang cá nhân không?",
    questionEn: "Is my full student ID visible on my public profile?",
    answerVi:
      "Không. Hồ sơ công khai không bao giờ hiển thị MSSV đầy đủ hay email của bạn. Ngay cả trong trang Cài đặt, hệ thống cũng chỉ hiển thị dạng đã che bớt một phần.",
    answerEn:
      "No. Public profiles never display your full student ID or email address. Even inside Settings, the student ID is partially masked.",
  },
  {
    id: "account-suspended-reason",
    category: "safety",
    questionVi: "Vì sao một tài khoản có thể bị tạm khóa?",
    questionEn: "Why might an account be suspended?",
    answerVi:
      "Tài khoản vi phạm nghiêm trọng điều khoản cộng đồng như đăng tin lừa đảo, phát tán liên kết độc hại, mạo danh người khác hoặc spam liên tục có thể bị Super Admin tạm khóa để bảo vệ sinh viên.",
    answerEn:
      "Accounts involved in scams, malicious links, impersonation, or persistent spam may be suspended by a Super Admin to protect the community.",
  },
  {
    id: "rate-limit-429",
    category: "safety",
    questionVi: "Tôi gặp thông báo thao tác quá nhanh (429) thì phải làm gì?",
    questionEn: "What should I do if I hit a rate-limit (429) message?",
    answerVi:
      "Đó là cơ chế chống spam và bảo vệ máy chủ khi có quá nhiều yêu cầu trong thời gian ngắn. Bạn chỉ cần chờ vài phút rồi thử thao tác lại bình thường.",
    answerEn:
      "Rate limiting protects the server from abuse and rapid request bursts. Wait a few minutes and try your action again.",
  },
  {
    id: "turnstile-verification",
    category: "safety",
    questionVi: "Màn hình đăng ký đôi khi có ô xác minh chống bot để làm gì?",
    questionEn: "Why does the sign-up form sometimes show an anti-bot check?",
    answerVi:
      "STP có thể bật xác minh Cloudflare Turnstile để chặn bot tự động tạo tài khoản rác, giúp giữ cộng đồng sạch và hệ thống ổn định hơn.",
    answerEn:
      "STP may enable Cloudflare Turnstile verification to block automated bot sign-ups and keep the platform reliable.",
  },
  {
    id: "email-verification-missing",
    category: "safety",
    questionVi: "Không thấy email xác minh tài khoản trong hộp thư đến thì làm sao?",
    questionEn: "What if I do not receive the email verification message?",
    answerVi:
      "Hãy kiểm tra thêm mục Thư rác (Spam/Junk) hoặc Quảng cáo, đợi 1–2 phút rồi nhấn gửi lại email xác minh. Đảm bảo bạn không gõ nhầm địa chỉ email.",
    answerEn:
      "Check your Spam/Junk or Promotions folder, wait a minute or two, then click resend verification email after confirming there are no typos in your address.",
  },
  {
    id: "audit-log-purpose",
    category: "safety",
    questionVi: "Nhật ký quản trị (Audit Log) lưu những gì?",
    questionEn: "What is recorded in the Admin Audit Log?",
    answerVi:
      "Các thao tác quan trọng của quản trị viên như duyệt/từ chối tài liệu, xử lý báo cáo, thay đổi trạng thái tài khoản, tạo/sửa redeem code hoặc cập nhật quỹ đóng góp đều được ghi nhận và tự động dọn bản ghi cũ quá 90 ngày.",
    answerEn:
      "Important admin actions—such as moderating materials, resolving reports, updating member status, managing redeem codes, and logging donations—are recorded and automatically retained for 90 days.",
  },
  {
    id: "never-share-otp",
    category: "safety",
    questionVi: "Ban quản trị STP có bao giờ nhắn hỏi mật khẩu hay mã OTP không?",
    questionEn: "Will STP admins ever ask for my password or OTP code?",
    answerVi:
      "Không bao giờ. Quản trị viên không bao giờ yêu cầu mật khẩu, mã xác minh Gmail hay mã OTP ngân hàng. Hãy cảnh giác với mọi tin nhắn giả mạo ban quản trị.",
    answerEn:
      "Never. STP administrators will never ask for your password, verification links, or banking OTPs. Treat any such message as a scam.",
  },
  {
    id: "firestore-security-rules",
    category: "safety",
    questionVi: "Dữ liệu riêng tư trên STP được bảo vệ ở tầng cơ sở dữ liệu thế nào?",
    questionEn: "How is private data protected at the database layer?",
    answerVi:
      "Hệ thống áp dụng bộ quy tắc Firestore Rules kiểm tra nghiêm ngặt quyền sở hữu từng tài liệu, phân quyền vai trò quản trị, giới hạn định dạng dữ liệu và chặn hoàn toàn truy cập trực tiếp vào các collection nhạy cảm.",
    answerEn:
      "Strict Firestore Security Rules enforce document ownership, role-based access control, schema validation, and complete lockouts on sensitive server-only collections.",
  },
  {
    id: "resubmit-deletion-request",
    category: "safety",
    questionVi: "Nếu yêu cầu xóa tài khoản trước đó bị từ chối hoặc lỗi thì có gửi lại được không?",
    questionEn: "Can I resubmit if a previous deletion request was rejected or failed?",
    answerVi:
      "Có. Khi trạng thái là bị từ chối (rejected) hoặc lỗi xử lý (failed), bạn có thể gửi lại yêu cầu mới ngay tại Cài đặt → Tài khoản kèm xác nhận mật khẩu.",
    answerEn:
      "Yes. If a prior request shows Rejected or Failed, you may submit a new request in Settings → Account with confirmation.",
  },
  {
    id: "report-privacy",
    category: "safety",
    questionVi: "Khi tôi gửi báo cáo vi phạm, người bị báo cáo có biết ai gửi không?",
    questionEn: "Does the reported user know who submitted a report?",
    answerVi:
      "Không. Thông tin người báo cáo chỉ hiển thị cho quản trị viên trong hàng đợi kiểm duyệt để đảm bảo an toàn và khách quan khi xử lý vi phạm.",
    answerEn:
      "No. Reporter identities are visible only to administrators reviewing the moderation queue.",
  },

  // 6. Đóng góp & Minh bạch (12)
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
      "STP administrators reconcile MoMo/VietQR transfers and infrastructure invoices, then record manual + / − adjustments in the Admin Donate console. Every update appends an immutable public ledger entry shown directly on the About page.",
  },
  {
    id: "donate-is-optional",
    category: "transparency",
    questionVi: "Việc ủng hộ (Donate) có bắt buộc để sử dụng STP không?",
    questionEn: "Is donating required to use STP?",
    answerVi:
      "Hoàn toàn không. Đóng góp là hoàn toàn tự nguyện để tiếp sức duy trì hạ tầng miễn phí cho cộng đồng sinh viên.",
    answerEn:
      "Not at all. Donations are completely voluntary and simply help keep the platform running for students.",
  },
  {
    id: "donate-vs-premium",
    category: "transparency",
    questionVi: "Donate ủng hộ máy chủ khác gì với thanh toán nâng cấp Premium?",
    questionEn: "How is donating different from paying for STP Premium?",
    answerVi:
      "Donate là khoản ủng hộ tự nguyện để duy trì quỹ máy chủ chung tại trang Giới thiệu. Nâng cấp Premium (15.000 đ/tháng) là gói mở khóa quyền lợi tài khoản như tích xanh, Tool Premium, 30 mục Đã lưu và AI không giới hạn.",
    answerEn:
      "Donations are voluntary support for the shared server fund shown on About. Premium (15,000 VND/month) unlocks account perks including the blue tick, Premium tools, 30 bookmarks, and unlimited AI.",
  },
  {
    id: "donate-ledger-retention",
    category: "transparency",
    questionVi: "Vì sao giao dịch sao kê quá 65 ngày trên trang About được xóa tự động?",
    questionEn: "Why are public ledger entries older than 65 days automatically removed?",
    answerVi:
      "Việc dọn dẹp các dòng nhật ký cũ hơn 65 ngày giúp tối ưu dung lượng cơ sở dữ liệu và giữ bảng công khai gọn nhẹ. Tổng số tiền đã nhận và đã sử dụng lũy kế vẫn được cộng dồn chính xác.",
    answerEn:
      "Pruning detailed log rows older than 65 days keeps database storage lean while preserving exact cumulative received and spent totals.",
  },
  {
    id: "donate-surplus",
    category: "transparency",
    questionVi: "Nếu tháng này tiền ủng hộ vượt mức 550.000 đ thì phần dư đi đâu?",
    questionEn: "What happens if donations exceed 550,000 VND in a given month?",
    answerVi:
      "Phần dư vẫn nằm nguyên trong Số dư quỹ vận hành hiện có (công khai ở trang About) và được dùng dự phòng cho chi phí máy chủ các tháng tiếp theo hoặc nâng cấp tài nguyên.",
    answerEn:
      "Any surplus remains in the Current fund balance shown on the About page and carries over to cover future hosting months or capacity upgrades.",
  },
  {
    id: "donate-edit-ledger",
    category: "transparency",
    questionVi: "Quản trị viên có thể lén sửa hoặc xóa giao dịch sao kê mới tạo không?",
    questionEn: "Can an admin silently edit or delete a recent ledger entry?",
    answerVi:
      "Không. Firestore Rules chặn hoàn toàn thao tác sửa (update) trên donationLedger và chỉ cho phép xóa bản ghi đã quá 65 ngày. Mọi điều chỉnh sai sót phải ghi thêm một bút toán giảm/tăng công khai mới.",
    answerEn:
      "No. Firestore Rules forbid updates on donationLedger and only allow deleting entries older than 65 days. Corrections must be posted as new transparent adjustment entries.",
  },
  {
    id: "donate-transfer-delay",
    category: "transparency",
    questionVi: "Tôi đã chuyển khoản ủng hộ nhưng chưa thấy cộng trên bảng sao kê?",
    questionEn: "I donated—why hasn't my contribution appeared in the ledger yet?",
    answerVi:
      "Vì quản trị viên đối soát thủ công từ sao kê MoMo/VietQR để tránh nhầm lẫn, có thể mất một khoảng thời gian ngắn trong ngày trước khi khoản ủng hộ hiển thị công khai.",
    answerEn:
      "Because transfers are reconciled manually against MoMo/VietQR statements to ensure accuracy, updates may take a short while to appear publicly.",
  },
  {
    id: "donate-qr-scan-tip",
    category: "transparency",
    questionVi: "Không quét được mã QR khi mở trang trên điện thoại thì làm thế nào?",
    questionEn: "What can I do if I cannot scan the QR code on the same phone?",
    answerVi:
      "Ở màn hình nâng cấp Premium, bạn có thể phóng to mã QR, tải ảnh mã về máy để mở từ ứng dụng ngân hàng/MoMo, hoặc sao chép thông tin nội dung chuyển khoản kèm Mã thành viên.",
    answerEn:
      "On the Premium upgrade modal, you can enlarge the QR code, save it to your gallery to scan inside your banking/MoMo app, or copy the exact transfer note with your Member ID.",
  },
  {
    id: "donate-contact-correction",
    category: "transparency",
    questionVi: "Nếu tôi phát hiện nhầm lẫn trong số tiền nâng cấp hoặc sao kê thì liên hệ ở đâu?",
    questionEn: "What if I notice a discrepancy in my upgrade payment or the ledger?",
    answerVi:
      "Bạn có thể giữ lại biên lai chuyển khoản (che thông tin nhạy cảm không cần thiết) và nhắn qua kênh liên hệ của ban quản trị hoặc gửi bài hỗ trợ kèm Mã thành viên để được kiểm tra ngay.",
    answerEn:
      "Keep your transfer receipt (with sensitive details obscured) and reach out to the admin team with your Member ID for prompt reconciliation.",
  },
  {
    id: "donate-community-support",
    category: "transparency",
    questionVi: "Ngoài việc đóng góp tiền, tôi có thể giúp STP phát triển bằng cách nào?",
    questionEn: "Besides donating, how else can I help STP grow?",
    answerVi:
      "Bạn có thể chia sẻ tài liệu học tập chất lượng, viết bài hướng dẫn kinh nghiệm trên Forum, báo cáo tin rác/lừa đảo và giới thiệu STP tới bạn cùng lớp TDTU.",
    answerEn:
      "You can contribute quality study materials, write helpful guides on the Forum, report spam or scams, and share STP with classmates.",
  },
];
