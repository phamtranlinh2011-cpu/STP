import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { AppProvider } from "@/components/providers/app-provider";
import {
  SEO_DESCRIPTION,
  SEO_KEYWORDS,
  SEO_TITLE,
  buildStructuredData,
  resolveSiteUrl,
} from "@/lib/seo-metadata.mjs";
import "./globals.css";

const siteUrl = resolveSiteUrl();
const structuredDataJson = JSON.stringify(buildStructuredData(siteUrl)).replace(/</g, "\\u003c");

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#15489d" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1423" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: SEO_TITLE,
    template: "%s | STP — Share Training Points",
  },
  description: SEO_DESCRIPTION,
  applicationName: "STP — Share Training Points",
  keywords: SEO_KEYWORDS,
  authors: [
    { name: "Lý Hoàng Gia Bảo", url: `${siteUrl}/about` },
    { name: "STP Student Community", url: siteUrl },
  ],
  creator: "STP — Share Training Points",
  publisher: "STP Student Community",
  category: "education",
  classification: "Student Community, Education, Training Points, Learning Materials",
  referrer: "strict-origin-when-cross-origin",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  robots: {
    index: true,
    follow: true,
    nocache: false,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/stp-mark.png", type: "image/png" },
    ],
    apple: [{ url: "/stp-mark.png", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "STP",
    statusBarStyle: "default",
  },
  openGraph: {
    type: "website",
    url: siteUrl,
    siteName: "STP — Share Training Points",
    locale: "vi_VN",
    alternateLocale: ["en_US"],
    title: SEO_TITLE,
    description: SEO_DESCRIPTION,
    images: [
      {
        url: "/stp-logo.png",
        width: 1040,
        height: 264,
        alt: "STP — Share Training Points",
      },
      {
        url: "/stp-mark.png",
        width: 768,
        height: 768,
        alt: "STP Emblem",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SEO_TITLE,
    description: SEO_DESCRIPTION,
    images: ["/stp-logo.png"],
  },
  other: {
    language: "Vietnamese, English",
    distribution: "global",
    rating: "general",
    "revisit-after": "1 days",
    target: "all",
    "msapplication-TileColor": "#15489d",
    "dc.title": SEO_TITLE,
    "dc.description": SEO_DESCRIPTION,
    "dc.language": "vi",
    "dc.subject": "Education, Student Community, Training Points, Study Materials",
    "dc.creator": "STP Student Community",
  },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const headerStore = await headers();
  const nonce = headerStore.get("x-nonce") || undefined;
  return (
    <html lang="vi" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: structuredDataJson }}
        />
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
