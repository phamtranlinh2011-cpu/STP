import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo-metadata.mjs";

export const metadata: Metadata = buildPageMetadata({
  title: "Cài đặt tài khoản",
  description: "Tùy chỉnh giao diện, ngôn ngữ, quyền riêng tư hồ sơ và bảo mật tài khoản STP.",
  path: "/settings",
  noIndex: true,
});

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
