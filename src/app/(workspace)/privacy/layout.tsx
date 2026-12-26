import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Chính sách bảo mật",
  description:
    "Quy định thu thập, lưu trữ, bảo vệ thông tin cá nhân và quyền yêu cầu xóa dữ liệu tài khoản của người dùng trên STP.",
  path: "/privacy",
});

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
