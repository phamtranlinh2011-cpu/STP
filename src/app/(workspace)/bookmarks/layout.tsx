import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Mục đã lưu",
  description: "Quản lý danh sách tài liệu, công cụ, cơ hội và bài viết diễn đàn bạn đã lưu trên STP.",
  path: "/bookmarks",
  noIndex: true,
});

export default function BookmarksLayout({ children }: { children: React.ReactNode }) {
  return children;
}
