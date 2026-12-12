export type Locale = "vi" | "en";
export const dictionaries = {
  vi: {
    home: "Trang chủ", drl: "Điểm rèn luyện", forum: "Forum", news: "Tin tức", opportunities: "Kiếm tiền", tools: "Tool", materials: "Tài liệu", about: "About", ranking: "Xếp hạng", bookmarks: "Đã lưu", profile: "Trang cá nhân", settings: "Cài đặt", notifications: "Thông báo", upgrade: "Nâng cấp", admin: "Quản trị", search: "Tìm kiếm", welcome: "Chào mừng đến với STP", tagline: "Chia sẻ kiến thức. Theo dõi tiến bộ. Cùng nhau phát triển.", members: "Thành viên", posts: "Bài viết", newsCount: "Tin tức", opportunitiesCount: "Cơ hội", explore: "Khám phá STP", login: "Đăng nhập", register: "Đăng ký", logout: "Đăng xuất", latest: "Mới nhất", viewAll: "Xem tất cả", light: "Sáng", dark: "Tối", loading: "Đang tải...", firebaseMissing: "Chưa kết nối Firebase. Hãy cấu hình biến môi trường để bật dữ liệu thật."
  },
  en: {
    home: "Home", drl: "Training points", forum: "Forum", news: "News", opportunities: "Opportunities", tools: "Tools", materials: "Materials", about: "About", ranking: "Ranking", bookmarks: "Saved", profile: "Profile", settings: "Settings", notifications: "Notifications", upgrade: "Upgrade", admin: "Admin", search: "Search", welcome: "Welcome to STP", tagline: "Share knowledge. Track progress. Grow together.", members: "Members", posts: "Posts", newsCount: "News", opportunitiesCount: "Opportunities", explore: "Explore STP", login: "Sign in", register: "Create account", logout: "Sign out", latest: "Latest", viewAll: "View all", light: "Light", dark: "Dark", loading: "Loading...", firebaseMissing: "Firebase is not connected. Configure environment variables to enable live data."
  }
} as const;
