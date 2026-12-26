import type { MetadataRoute } from "next";
import { resolveSiteUrl } from "@/lib/seo-metadata.mjs";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = resolveSiteUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/about",
          "/drl",
          "/news",
          "/opportunities",
          "/tools",
          "/materials",
          "/forum",
          "/ranking",
          "/terms",
          "/privacy",
          "/upgrade",
          "/google4fca74f3f0065159.html",
        ],
        disallow: [
          "/api/",
          "/admin",
          "/admin/",
          "/settings",
          "/notifications",
          "/bookmarks",
          "/login",
          "/register",
          "/forgot-password",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
