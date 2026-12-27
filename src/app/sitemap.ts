import type { MetadataRoute } from "next";
import { adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { resolveSiteUrl } from "@/lib/seo-metadata.mjs";

export const revalidate = 3600;

const PUBLIC_ROUTES: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}> = [
  { path: "", changeFrequency: "daily", priority: 1.0 },
  { path: "/materials", changeFrequency: "daily", priority: 0.9 },
  { path: "/forum", changeFrequency: "daily", priority: 0.9 },
  { path: "/tools", changeFrequency: "weekly", priority: 0.85 },
  { path: "/opportunities", changeFrequency: "daily", priority: 0.85 },
  { path: "/news", changeFrequency: "daily", priority: 0.85 },
  { path: "/drl", changeFrequency: "weekly", priority: 0.8 },
  { path: "/ranking", changeFrequency: "daily", priority: 0.75 },
  { path: "/about", changeFrequency: "weekly", priority: 0.75 },
  { path: "/faq", changeFrequency: "weekly", priority: 0.75 },
  { path: "/upgrade", changeFrequency: "monthly", priority: 0.6 },
  { path: "/terms", changeFrequency: "monthly", priority: 0.4 },
  { path: "/privacy", changeFrequency: "monthly", priority: 0.4 },
];

function resolveDocDate(data: Record<string, unknown>, fallback: Date): Date {
  for (const field of ["updatedAt", "createdAt", "publishedAt"]) {
    const raw = data[field];
    if (
      raw &&
      typeof raw === "object" &&
      "toDate" in raw &&
      typeof (raw as { toDate?: unknown }).toDate === "function"
    ) {
      try {
        const parsed = (raw as { toDate: () => Date }).toDate();
        if (!Number.isNaN(parsed.getTime())) return parsed;
      } catch {
        // Ignore malformed timestamp and fall back.
      }
    }
  }
  return fallback;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = resolveSiteUrl();
  const now = new Date();
  const entries: MetadataRoute.Sitemap = PUBLIC_ROUTES.map((route) => ({
    url: `${siteUrl}${route.path}`,
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  if (!hasAdminCredentials) {
    return entries;
  }

  try {
    const db = adminDb();
    const specs = [
      {
        collection: "forumPosts",
        orderField: "createdAt",
        buildPath: (id: string) => `/forum?post=${encodeURIComponent(id)}`,
        changeFrequency: "weekly" as const,
        priority: 0.7,
      },
      {
        collection: "opportunities",
        orderField: "createdAt",
        buildPath: (id: string) => `/opportunities?post=${encodeURIComponent(id)}`,
        changeFrequency: "weekly" as const,
        priority: 0.75,
      },
      {
        collection: "news",
        orderField: "publishedAt",
        buildPath: (id: string) => `/news#${encodeURIComponent(id)}`,
        changeFrequency: "weekly" as const,
        priority: 0.7,
      },
      {
        collection: "tools",
        orderField: "createdAt",
        buildPath: (id: string) => `/tools#${encodeURIComponent(id)}`,
        changeFrequency: "monthly" as const,
        priority: 0.65,
      },
      {
        collection: "materials",
        orderField: "createdAt",
        buildPath: (id: string) => `/materials#${encodeURIComponent(id)}`,
        changeFrequency: "monthly" as const,
        priority: 0.65,
      },
    ];

    const settled = await Promise.allSettled(
      specs.map(async (spec) => {
        const snap = await db
          .collection(spec.collection)
          .where("status", "==", "published")
          .orderBy(spec.orderField, "desc")
          .limit(100)
          .get();
        return snap.docs.map((doc) => ({
          url: `${siteUrl}${spec.buildPath(doc.id)}`,
          lastModified: resolveDocDate(doc.data() || {}, now),
          changeFrequency: spec.changeFrequency,
          priority: spec.priority,
        }));
      }),
    );

    for (const item of settled) {
      if (item.status === "fulfilled") {
        entries.push(...item.value);
      }
    }
  } catch {
    // Keep static sitemap resilient even if Firestore is temporarily unreachable at build/runtime.
  }

  return entries;
}
