import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Hồ sơ thành viên",
  description: "Xem hồ sơ cộng đồng và các bài viết công khai của thành viên trên STP.",
  noIndex: true,
});

export default function MemberProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
