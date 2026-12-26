import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Đăng nhập",
  description: "Đăng nhập vào tài khoản STP để theo dõi điểm rèn luyện, thảo luận và lưu tài liệu học tập.",
  path: "/login",
  noIndex: true,
});

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
