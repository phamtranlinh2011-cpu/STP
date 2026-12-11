import { NextResponse } from "next/server";
import { adminDb, hasAdminCredentials } from "@/lib/firebase/admin";

export const runtime = "nodejs";

type PublicStatsPayload = {
  members: number | null;
  posts: number | null;
  news: number | null;
  opportunities: number | null;
  source: "admin" | "client";
};

const CACHE_TTL_MS = 60_000;
const statsGlobal = globalThis as typeof globalThis & {
  __stpPublicStatsCache?: { value: PublicStatsPayload; expiresAt: number };
  __stpPublicStatsInFlight?: Promise<PublicStatsPayload>;
};

async function loadPublicStats(): Promise<PublicStatsPayload> {
  const db = adminDb();
  const [members, posts, news, opportunities] = await Promise.all([
    db.collection("users").where("status", "==", "active").count().get(),
    db.collection("forumPosts").where("status", "==", "published").count().get(),
    db.collection("news").where("status", "==", "published").count().get(),
    db.collection("opportunities").where("status", "==", "published").count().get(),
  ]);
  return {
    members: members.data().count,
    posts: posts.data().count,
    news: news.data().count,
    opportunities: opportunities.data().count,
    source: "admin",
  };
}

export async function GET() {
  if (!hasAdminCredentials) {
    return NextResponse.json(
      { members: null, posts: null, news: null, opportunities: null, source: "client" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
  const now = Date.now();
  const cached = statsGlobal.__stpPublicStatsCache;
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(cached.value, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
    });
  }

  try {
    if (!statsGlobal.__stpPublicStatsInFlight) {
      statsGlobal.__stpPublicStatsInFlight = loadPublicStats()
        .then((payload) => {
          statsGlobal.__stpPublicStatsCache = {
            value: payload,
            expiresAt: Date.now() + CACHE_TTL_MS,
          };
          return payload;
        })
        .finally(() => {
          statsGlobal.__stpPublicStatsInFlight = undefined;
        });
    }
    const payload = await statsGlobal.__stpPublicStatsInFlight;
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch {
    if (cached) {
      return NextResponse.json(cached.value, {
        headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=300" },
      });
    }
    return NextResponse.json(
      { members: null, posts: null, news: null, opportunities: null, source: "client" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}

