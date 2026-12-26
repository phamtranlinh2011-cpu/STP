import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Giới thiệu",
  description:
    "Tìm hiểu về STP — Share Training Points TDTU, nhà sáng lập Lý Hoàng Gia Bảo, mục tiêu cộng đồng và báo cáo minh bạch đóng góp duy trì hệ thống.",
  path: "/about",
});

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
