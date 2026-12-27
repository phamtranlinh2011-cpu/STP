import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "FAQ — Câu hỏi thường gặp",
  description:
    "100 câu hỏi thường gặp về STP — Share Training Points TDTU: tài khoản, điểm rèn luyện DRL, tài liệu, Tool, cơ hội, bảo mật, Redeem code và minh bạch đóng góp.",
  path: "/faq",
});

export default function FaqLayout({ children }: { children: React.ReactNode }) {
  return children;
}
