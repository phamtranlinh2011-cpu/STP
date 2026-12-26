import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Công cụ hỗ trợ sinh viên",
  description:
    "Khám phá bộ công cụ học tập, lập trình, thiết kế, tự động hóa và tiện ích AI hữu ích giúp sinh viên học tập hiệu quả hơn.",
  path: "/tools",
});

export default function ToolsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
