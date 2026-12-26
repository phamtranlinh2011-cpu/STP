import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Thông báo",
  description: "Xem thông báo hoạt động cộng đồng và cập nhật tài khoản STP cá nhân của bạn.",
  path: "/notifications",
  noIndex: true,
});

export default function NotificationsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
