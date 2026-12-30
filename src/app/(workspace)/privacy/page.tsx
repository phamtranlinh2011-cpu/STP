"use client";

import Link from "next/link";
import { PageHeading } from "@/components/ui/page-heading";
import { useApp } from "@/components/providers/app-provider";

export default function PrivacyPage() {
  const { locale } = useApp();
  const isEn = locale === "en";

  const retentionRows = isEn
    ? [
        { type: "Account profile & member content", period: "While the account stays active, or until removed by the member or deletion workflow." },
        { type: "Previous username after rename", period: "Held on cooldown for 30 days to prevent impersonation before becoming reusable." },
        { type: "Rate-limit & anti-abuse counters", period: "Automatically expire shortly after each security window (minutes to hours)." },
        { type: "Audit logs & moderation reports", period: "Retained for up to 90 days for security reviews and abuse prevention." },
        { type: "Approved deletion requests", period: "Processed daily (typically 24–72 hours after approval); an anonymized receipt with no PII is retained for accountability." },
      ]
    : [
        { type: "Hồ sơ tài khoản & nội dung thành viên", period: "Trong suốt thời gian tài khoản hoạt động, hoặc cho đến khi thành viên xóa / yêu cầu xóa." },
        { type: "Username cũ sau khi đổi tên", period: "Tạm giữ 30 ngày để chống mạo danh trước khi cho phép tài khoản khác sử dụng lại." },
        { type: "Bộ đếm giới hạn tốc độ & chống lạm dụng", period: "Tự động hết hạn ngắn hạn sau mỗi cửa sổ bảo mật (từ vài phút đến vài giờ)." },
        { type: "Nhật ký kiểm toán & báo cáo vi phạm", period: "Lưu tối đa 90 ngày để rà soát sự cố và bảo vệ an toàn cộng đồng." },
        { type: "Yêu cầu xóa tài khoản đã duyệt", period: "Xử lý tự động hàng ngày (thường 24–72 giờ sau khi duyệt); chỉ giữ lại biên nhận ẩn danh không chứa thông tin cá nhân." },
      ];

  return (
    <>
      <PageHeading
        eyebrow="STP POLICY"
        title={isEn ? "Privacy policy" : "Chính sách quyền riêng tư"}
        description={
          isEn
            ? "Updated December 28, 2026. How STP collects, retains, protects, and handles personal data requests."
            : "Cập nhật ngày 28/12/2026. Cách STP thu thập, lưu trữ, bảo vệ và xử lý yêu cầu dữ liệu cá nhân."
        }
      />

      <article className="card card-pad" style={{ display: "grid", gap: 22 }}>
        <section>
          <h2 className="section-title">{isEn ? "1. Data STP collects" : "1. Dữ liệu STP thu thập"}</h2>
          <p className="muted">
            {isEn
              ? "STP collects only the data required to run the community: display name, username, Gmail address, sequential 6-digit Member ID, student ID (isolated in private storage and never displayed publicly), preferences, social follow/block state, uploaded images, and member-created posts, comments, materials, and reports. Security controls also store one-way hashes (HMAC/SHA-256) and short-lived rate-limit counters."
              : "STP chỉ thu thập dữ liệu cần thiết để vận hành cộng đồng: họ tên hiển thị, username, Gmail, mã thành viên 6 chữ số, mã sinh viên (lưu trong khu vực riêng tư và không hiển thị công khai), cài đặt, trạng thái theo dõi/chặn, ảnh tải lên và bài viết/bình luận/tài liệu/báo cáo do thành viên tạo. Hệ thống bảo mật đồng thời sử dụng dấu băm một chiều (HMAC/SHA-256) và bộ đếm giới hạn tần suất ngắn hạn."}
          </p>
        </section>

        <section>
          <h2 className="section-title">{isEn ? "2. Passwords and university credentials" : "2. Mật khẩu và thông tin trường"}</h2>
          <p className="muted">
            {isEn
              ? "Passwords are managed exclusively by Firebase Authentication and are never stored in Firestore. STP does not ask for or store TDTU portal passwords. Authentication tokens, secrets, and passwords are never written to application logs. Profile and Forum images are served via short-lived signed URLs after server-side access checks."
              : "Mật khẩu do Firebase Authentication quản lý hoàn toàn và không bao giờ lưu trong Firestore. STP không yêu cầu hoặc lưu mật khẩu cổng thông tin TDTU. Token xác thực, khóa bí mật và mật khẩu không được ghi vào log ứng dụng. Ảnh hồ sơ và ảnh Forum được phân phối bằng liên kết ký số có thời hạn sau khi máy chủ kiểm tra quyền."}
          </p>
        </section>

        <section>
          <h2 className="section-title">{isEn ? "3. Purpose and third-party infrastructure" : "3. Mục đích sử dụng & hạ tầng bên thứ ba"}</h2>
          <p className="muted">
            {isEn
              ? "Member data is used solely for account verification, community features, moderation, support, and security. STP never sells or shares personal data for third-party advertising. Infrastructure relies on Google/Firebase (Authentication, Firestore, Storage), Cloudflare Turnstile when bot verification is enabled, and Groq to power STP AI replies. When you chat with STP AI, STP sends your current message, short-term session history, display name, role, account rank, and student-verification status; your own DRL summary is sent only when you ask about scores, and your username, Member ID, and short bio are sent only when you ask about your own profile. Gmail addresses and student IDs are never sent to Groq. Messages detected as self-harm or crisis signals receive a fixed safety response immediately without calling Groq and are not logged or saved to localStorage. Chat history saved in your browser's localStorage is scoped per account and cleared on sign-out or reset."
              : "Dữ liệu chỉ được dùng để xác minh tài khoản, vận hành tính năng cộng đồng, kiểm duyệt nội dung, hỗ trợ và bảo mật. STP không bán hoặc chia sẻ dữ liệu cá nhân cho quảng cáo bên thứ ba. Hạ tầng sử dụng Google/Firebase (Xác thực, Firestore, Storage), Cloudflare Turnstile khi bật xác minh chống bot và Groq để vận hành STP AI. Khi bạn nhắn với STP AI, hệ thống chỉ gửi tin nhắn hiện tại, lịch sử ngắn hạn của phiên trò chuyện, tên hiển thị, vai trò, hạng tài khoản và trạng thái xác minh sinh viên; tóm tắt điểm rèn luyện (DRL) của chính bạn chỉ gửi khi bạn hỏi về điểm, còn username, mã thành viên và bio ngắn chỉ gửi khi bạn hỏi về chính mình. Gmail và mã sinh viên (MSSV) không bao giờ được gửi sang Groq. Tin nhắn có dấu hiệu khủng hoảng hoặc tự làm đau bản thân được trả ngay câu hỗ trợ khẩn cấp cố định, không gửi sang Groq, không ghi log và không lưu trên thiết bị. Lịch sử chat lưu trong localStorage của trình duyệt được tách theo từng tài khoản và tự xóa khi đăng xuất hoặc bấm xóa."}
          </p>
        </section>

        <section>
          <h2 className="section-title">{isEn ? "4. Retention periods" : "4. Thời hạn lưu trữ"}</h2>
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.92rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--border)" }}>
                  <th style={{ textAlign: "left", padding: "10px 8px" }}>{isEn ? "Data category" : "Loại dữ liệu"}</th>
                  <th style={{ textAlign: "left", padding: "10px 8px" }}>{isEn ? "Retention" : "Thời hạn lưu trữ"}</th>
                </tr>
              </thead>
              <tbody>
                {retentionRows.map((row) => (
                  <tr key={row.type} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "10px 8px", fontWeight: 600 }}>{row.type}</td>
                    <td style={{ padding: "10px 8px" }} className="muted">{row.period}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2 className="section-title">{isEn ? "5. Data requests and deletion workflow" : "5. Quy trình yêu cầu dữ liệu & xóa tài khoản"}</h2>
          <ol className="muted" style={{ paddingLeft: 20, lineHeight: 1.8 }}>
            <li>
              {isEn ? "Review or update your name, username, bio, notification preferences, and profile visibility directly in " : "Xem hoặc chỉnh sửa họ tên, username, giới thiệu, thông báo và quyền hiển thị hồ sơ trực tiếp tại "}
              <Link className="text-link" href="/settings">{isEn ? "Settings" : "Cài đặt"}</Link>.
            </li>
            <li>
              {isEn
                ? "Submit an account deletion request in Settings. Admins review requests (usually within 48 hours). Once approved, a daily scheduled worker permanently deletes your profile, private records, uploaded files, Auth account, and owned claims while anonymizing historical discussion authorship."
                : "Gửi yêu cầu xóa tài khoản trong trang Cài đặt. Quản trị viên xem xét duyệt (thường trong vòng 48 giờ). Sau khi duyệt, tác vụ tự động hàng ngày sẽ xóa hồ sơ, dữ liệu riêng tư, ảnh tải lên, tài khoản đăng nhập và các bản giữ chỗ thuộc sở hữu của bạn, đồng thời ẩn danh hóa tên tác giả trên các bài/bình luận cần giữ."}
            </li>
            <li>
              {isEn
                ? "For privacy inquiries or complaints, submit a report inside STP with your 6-digit Member ID (never include passwords or OTPs). Initial responses are targeted within 72 business hours, aligned with Vietnam's Decree 13/2023/ND-CP on personal data protection."
                : "Với thắc mắc hoặc khiếu nại về quyền riêng tư, hãy gửi báo cáo trong STP kèm Mã thành viên 6 chữ số (không bao giờ gửi mật khẩu hoặc OTP). Phản hồi ban đầu dự kiến trong vòng 72 giờ làm việc, theo định hướng Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân."}
            </li>
          </ol>
        </section>

        <section>
          <h2 className="section-title">{isEn ? "6. Operator contact & scope" : "6. Liên hệ vận hành & phạm vi"}</h2>
          <p className="muted">
            {isEn
              ? "Operator: STP — Share Training Points community team (an independent student project, not affiliated with or representing TDTU). Contact the STP admin team via the in-app Report/Feedback flow or review our "
              : "Đơn vị vận hành: Ban quản trị dự án cộng đồng STP — Share Training Points (dự án độc lập, không đại diện TDTU). Liên hệ Quản trị viên STP qua mục Báo cáo/Phản hồi trong ứng dụng hoặc xem thêm "}
            <Link className="text-link" href="/terms">{isEn ? "Terms of use" : "Quy định sử dụng"}</Link>
            {isEn ? " and " : " và "}
            <Link className="text-link" href="/faq">FAQ</Link>.
            {isEn
              ? " Major policy updates are published on this page with an updated effective date."
              : " Khi có thay đổi quan trọng, phiên bản mới sẽ được đăng tại trang này kèm ngày cập nhật."}
          </p>
        </section>
      </article>
    </>
  );
}
