import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Kiếm tiền & cơ hội",
  description:
    "Tổng hợp học bổng, cuộc thi học thuật, bounty, việc làm part-time và chương trình thực tập phù hợp cho sinh viên TDTU.",
  path: "/opportunities",
});

export default function OpportunitiesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
