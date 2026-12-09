"use client";

import { PageHeading } from "@/components/ui/page-heading";
import { useApp } from "@/components/providers/app-provider";

export default function TermsPage() {
  const { locale } = useApp();
  const isEn = locale === "en";
  const rules = isEn ? [
    "Provide accurate information and use only your own account.",
    "Do not impersonate students, spam, harass, publish unlawful content or violate another person's privacy.",
    "Never publish passwords, OTPs, login credentials or another person's personal data.",
    "Cite the source when sharing opportunities. Members must independently verify employers and terms before participating.",
    "Administrators may hide violating content and take account action under a transparent internal process.",
    "STP is an independent community project and does not represent TDTU.",
  ] : [
    "Cung cấp thông tin chính xác và chỉ sử dụng tài khoản của chính mình.",
    "Không giả mạo sinh viên, spam, quấy rối, đăng nội dung vi phạm pháp luật hoặc xâm phạm quyền riêng tư.",
    "Không đăng mật khẩu, OTP, thông tin đăng nhập hoặc dữ liệu cá nhân của người khác.",
    "Khi chia sẻ cơ hội, cần ghi nguồn; thành viên tự xác minh nhà tuyển dụng và điều khoản trước khi tham gia.",
    "Quản trị viên có thể ẩn nội dung vi phạm và xử lý tài khoản theo quy trình nội bộ minh bạch.",
    "STP là dự án cộng đồng độc lập, không đại diện TDTU.",
  ];
  return <>
    <PageHeading eyebrow="STP POLICY" title={isEn ? "Terms of use" : "Quy định sử dụng"} description={isEn ? "Principles for maintaining a safe and respectful community." : "Các nguyên tắc giúp giữ môi trường cộng đồng an toàn và tôn trọng."}/>
    <article className="card card-pad"><ol style={{ paddingLeft: 22, lineHeight: 2 }}>{rules.map((rule, index) => <li key={index}>{rule}</li>)}</ol></article>
  </>;
}
