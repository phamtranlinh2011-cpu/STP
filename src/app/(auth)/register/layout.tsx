import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Đăng ký tài khoản",
  description: "Tạo tài khoản cộng đồng sinh viên STP để sử dụng công cụ học tập, diễn đàn và theo dõi DRL.",
  path: "/register",
  noIndex: true,
});

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
