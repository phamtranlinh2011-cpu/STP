import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Diễn đàn sinh viên",
  description:
    "Thảo luận học tập, hỏi đáp môn học, review kinh nghiệm thi cử và kết nối cùng cộng đồng sinh viên TDTU trên diễn đàn STP.",
  path: "/forum",
});

export default function ForumLayout({ children }: { children: React.ReactNode }) {
  return children;
}
