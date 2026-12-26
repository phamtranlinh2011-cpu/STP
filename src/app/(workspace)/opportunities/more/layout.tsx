import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Chi tiết cơ hội",
  description:
    "Thông tin chi tiết, điều kiện và hướng dẫn ứng tuyển cho các cơ hội học bổng, cuộc thi và việc làm trên STP.",
  noIndex: true,
});

export default function OpportunityMoreLayout({ children }: { children: React.ReactNode }) {
  return children;
}
