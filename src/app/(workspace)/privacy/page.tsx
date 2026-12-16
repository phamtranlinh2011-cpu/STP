"use client";

import { PageHeading } from "@/components/ui/page-heading";
import { useApp } from "@/components/providers/app-provider";

export default function PrivacyPage() {
  const { locale } = useApp();
  const isEn = locale === "en";
  return <>
    <PageHeading eyebrow="STP POLICY" title={isEn ? "Privacy policy" : "Chính sách quyền riêng tư"} description={isEn ? "What information STP handles and how member data is protected." : "Thông tin về dữ liệu được thu thập và cách STP bảo vệ thành viên."}/>
    <article className="card card-pad">
      <h2 className="section-title">{isEn ? "Account data" : "Dữ liệu tài khoản"}</h2>
      <p className="muted">{isEn ? "STP should collect only information needed to operate the service: name, username, email, student ID, preferences and member-created content. Email and student ID are stored in restricted records; student IDs are not displayed publicly." : "STP chỉ nên thu thập thông tin cần thiết: họ tên, username, Gmail, mã sinh viên, cài đặt và nội dung do thành viên tạo. Email và mã sinh viên được lưu trong khu vực riêng tư; mã sinh viên không hiển thị công khai."}</p>
      <h2 className="section-title" style={{ marginTop: 22 }}>{isEn ? "Passwords and university credentials" : "Mật khẩu và thông tin trường"}</h2>
      <p className="muted">{isEn ? "Passwords are managed by Firebase Authentication and are not stored in Firestore. Do not enter or store TDTU portal passwords in the current version. Authentication tokens and passwords must never be written to logs." : "Mật khẩu do Firebase Authentication quản lý, không lưu trong Firestore. Không nhập hoặc lưu mật khẩu cổng thông tin TDTU trong phiên bản hiện tại. Không ghi token, password hoặc thông tin xác thực vào log."}</p>
      <h2 className="section-title" style={{ marginTop: 22 }}>{isEn ? "Data requests" : "Yêu cầu dữ liệu"}</h2>
      <p className="muted">{isEn ? "Members may request correction or deletion of an account through STP's review process. Before production use, the operator must publish contact details, retention periods and the data request procedure, and assess compliance with applicable Vietnamese law." : "Thành viên có thể yêu cầu cập nhật hoặc xóa tài khoản theo quy trình quản trị STP. Trước khi đưa vào sử dụng thật, nhóm vận hành cần bổ sung thông tin liên hệ, thời hạn lưu trữ, quy trình xử lý yêu cầu dữ liệu và đánh giá tuân thủ pháp luật Việt Nam."}</p>
    </article>
  </>;
}
