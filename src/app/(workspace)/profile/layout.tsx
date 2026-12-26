import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Trang cá nhân",
  description: "Quản lý thông tin hồ sơ, ảnh đại diện và đóng góp cộng đồng của bạn trên STP.",
  path: "/profile",
  noIndex: true,
});

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
