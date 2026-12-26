import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Bảng xếp hạng đóng góp",
  description:
    "Vinh danh các thành viên tích cực đóng góp bài viết diễn đàn và tài liệu học tập được duyệt trong cộng đồng sinh viên STP.",
  path: "/ranking",
});

export default function RankingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
