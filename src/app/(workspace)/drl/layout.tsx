import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Điểm rèn luyện (DRL)",
  description:
    "Theo dõi và tự tính điểm rèn luyện TDTU theo 6 hạng mục, xếp loại chuẩn cẩm nang và lưu lịch sử tiến độ qua từng học kỳ trên STP.",
  path: "/drl",
});

export default function DrlLayout({ children }: { children: React.ReactNode }) {
  return children;
}
