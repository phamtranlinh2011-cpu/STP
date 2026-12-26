import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Kho tài liệu học tập",
  description:
    "Khám phá giáo trình, đề cương ôn tập, slide bài giảng và ghi chú môn học đã kiểm duyệt dành cho sinh viên trên STP.",
  path: "/materials",
});

export default function MaterialsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
