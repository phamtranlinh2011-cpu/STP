import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { AppProvider } from "@/components/providers/app-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "STP — Share Training Points", template: "%s | STP — Share Training Points" },
  description: "Không gian kết nối, theo dõi điểm rèn luyện và chia sẻ cơ hội dành cho cộng đồng sinh viên.",
  applicationName: "STP",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "STP — Share Training Points",
    description: "Share Training Points — Student community platform to track training points (DRL), share moderated learning materials, discover tools and opportunities, and chat with STP AI.",
    type: "website",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body>
        <AppProvider>{children}</AppProvider>
        <Analytics />
      </body>
    </html>
  );
}
