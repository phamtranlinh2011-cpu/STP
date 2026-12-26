import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Nâng cấp STP Premium",
  description:
    "So sánh gói STP Free và Premium (15.000 đ/tháng) để mở khóa trợ lý AI không giới hạn, công cụ nâng cao và ưu đãi thành viên.",
  path: "/upgrade",
});

export default function UpgradeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
