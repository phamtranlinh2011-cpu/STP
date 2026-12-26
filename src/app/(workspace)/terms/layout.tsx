import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Điều khoản sử dụng",
  description:
    "Quy tắc cộng đồng, điều khoản sử dụng dịch vụ, trách nhiệm nội dung và giới hạn hoạt động trên nền tảng STP.",
  path: "/terms",
});

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
