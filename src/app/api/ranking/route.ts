import { NextResponse } from "next/server";
import type { DocumentData } from "firebase-admin/firestore";
import { adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { computeContributionRanking, type RankingProfileInput, type RankingRow } from "@/lib/ranking-core.mjs";

export const runtime = "nodejs";

type RankingPayload = {
  rows: RankingRow[];
  source: "admin" | "client";
};

const CACHE_TTL_MS = 60_000;
const rankingGlobal = globalThis as typeof globalThis & {
  __stpRankingCache?: { value: RankingPayload; expiresAt: number };
  __stpRankingInFlight?: Promise<RankingPayload>;
};

async function fetchPublishedContributions(collectionName: string) {
  const db = adminDb();
  try {
    return await db
      .collection(collectionName)
      .where("status", "==", "published")
      .orderBy("createdAt", "desc")
      .limit(200)
      .select("authorId", "authorName")
      .get();
  } catch {
    return await db
      .collection(collectionName)
      .where("status", "==", "published")
      .limit(200)
      .select("authorId", "authorName")
      .get();
  }
}

async function loadRanking(): Promise<RankingPayload> {
  const db = adminDb();
  const [postsSnap, materialsSnap] = await Promise.all([
    fetchPublishedContributions("forumPosts"),
    fetchPublishedContributions("materials"),
  ]);

  const posts = postsSnap.docs.map((docSnap) => docSnap.data() as { authorId?: string; authorName?: string });
  const materials = materialsSnap.docs.map((docSnap) => docSnap.data() as { authorId?: string; authorName?: string });

  const contributorIds = new Set<string>();
  for (const item of [...posts, ...materials]) {
    if (typeof item.authorId === "string" && item.authorId.trim()) {
      contributorIds.add(item.authorId.trim());
    }
  }

  const profilesByUid: Record<string, RankingProfileInput> = {};
  const refs = [...contributorIds].map((uid) => db.collection("users").doc(uid));
  for (let i = 0; i < refs.length; i += 100) {
    const chunk = refs.slice(i, i + 100);
    if (chunk.length === 0) continue;
    const snaps = await db.getAll(...chunk);
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const data = snap.data() as DocumentData;
      profilesByUid[snap.id] = {
        fullName: typeof data.fullName === "string" ? data.fullName : undefined,
        memberId: typeof data.memberId === "string" ? data.memberId : undefined,
        rank: data.rank,
        premiumExpiresAt: data.premiumExpiresAt,
        status: typeof data.status === "string" ? data.status : undefined,
      };
    }
  }

  return {
    rows: computeContributionRanking(posts, materials, profilesByUid, 50),
    source: "admin",
  };
}

export async function GET() {
  if (!hasAdminCredentials) {
    return NextResponse.json(
      { rows: [], source: "client" } satisfies RankingPayload,
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const now = Date.now();
  const cached = rankingGlobal.__stpRankingCache;
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(cached.value, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
    });
  }

  try {
    if (!rankingGlobal.__stpRankingInFlight) {
      rankingGlobal.__stpRankingInFlight = loadRanking()
        .then((payload) => {
          rankingGlobal.__stpRankingCache = {
            value: payload,
            expiresAt: Date.now() + CACHE_TTL_MS,
          };
          return payload;
        })
        .finally(() => {
          rankingGlobal.__stpRankingInFlight = undefined;
        });
    }
    const payload = await rankingGlobal.__stpRankingInFlight;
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
      { rows: [], source: "client" } satisfies RankingPayload,
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}
