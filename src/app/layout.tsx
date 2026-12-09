import type { Metadata } from "next";
import { AppProvider } from "@/components/providers/app-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "STP — Share Training Points", template: "%s | STP — Share Training Points" },
  description: "Không gian kết nối, theo dõi điểm rèn luyện và chia sẻ cơ hội dành cho cộng đồng sinh viên.",
  applicationName: "STP",
  icons: { icon: "/favicon.svg" }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="vi" suppressHydrationWarning><body><AppProvider>{children}</AppProvider></body></html>;
}
