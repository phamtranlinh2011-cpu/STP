import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Tin tức sinh viên",
  description:
    "Cập nhật tin tức, thông báo sự kiện, hoạt động ngoại khóa và những thay đổi mới nhất từ cộng đồng sinh viên STP.",
  path: "/news",
});

export default function NewsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
