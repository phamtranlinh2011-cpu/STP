import { NextResponse } from "next/server";
import { FieldPath, type DocumentData, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { CONTRIBUTION_STATS_COLLECTION } from "@/lib/firebase/contribution-stats";
import { computeContributionRanking, type RankingProfileInput, type RankingRow } from "@/lib/ranking-core.mjs";
import { resolveEffectiveUserRank } from "@/lib/redeem-code.mjs";

export const runtime = "nodejs";

type RankingPayload = {
  rows: RankingRow[];
  source: "admin" | "client";
};

const CACHE_TTL_MS = 60_000;
const MAX_FALLBACK_SCAN_DOCS = 5_000;
const PAGE_SIZE = 500;
const rankingGlobal = globalThis as typeof globalThis & {
  __stpRankingCache?: { value: RankingPayload; expiresAt: number };
  __stpRankingInFlight?: Promise<RankingPayload>;
};

async function fetchPublishedContributions(collectionName: string) {
  const db = adminDb();
  const items: Array<{ authorId?: string; authorName?: string }> = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  while (items.length < MAX_FALLBACK_SCAN_DOCS) {
    let q = db
      .collection(collectionName)
      .where("status", "==", "published")
      .orderBy(FieldPath.documentId())
      .select("authorId", "authorName")
      .limit(PAGE_SIZE);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.get();
    if (snap.empty) break;
    for (const docSnap of snap.docs) {
      items.push(docSnap.data() as { authorId?: string; authorName?: string });
    }
    cursor = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE_SIZE) break;
  }
  return items;
}

async function fetchProfilesByUid(uids: string[]): Promise<Record<string, RankingProfileInput>> {
  const db = adminDb();
  const profilesByUid: Record<string, RankingProfileInput> = {};
  const refs = uids.map((uid) => db.collection("users").doc(uid));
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
  return profilesByUid;
}

async function loadRanking(): Promise<RankingPayload> {
  const db = adminDb();
  try {
    const statsSnap = await db
      .collection(CONTRIBUTION_STATS_COLLECTION)
      .orderBy("score", "desc")
      .limit(50)
      .get();
    if (!statsSnap.empty) {
      const uids = statsSnap.docs.map((docSnap) => docSnap.id);
      const profilesByUid = await fetchProfilesByUid(uids);
      const rows: RankingRow[] = [];
      for (const docSnap of statsSnap.docs) {
        const data = docSnap.data() as DocumentData;
        const profile = profilesByUid[docSnap.id];
        if (profile && profile.status && profile.status !== "active") continue;
        const posts = Math.max(0, Math.floor(Number(data.posts || 0)));
        const materials = Math.max(0, Math.floor(Number(data.materials || 0)));
        const score = Math.max(0, Math.floor(Number(data.score || 0)));
        if (posts === 0 && materials === 0 && score === 0) continue;
        rows.push({
          uid: docSnap.id,
          name: (typeof profile?.fullName === "string" && profile.fullName.trim()) || String(data.name || "Thành viên"),
          memberId: typeof profile?.memberId === "string" && /^\d{6}$/.test(profile.memberId)
            ? profile.memberId
            : (typeof data.memberId === "string" && /^\d{6}$/.test(data.memberId) ? data.memberId : null),
          rank: profile ? resolveEffectiveUserRank(profile.rank, profile.premiumExpiresAt) : (data.rank === "premium" ? "premium" : "free"),
          posts,
          materials,
          score,
        });
      }
      if (rows.length > 0) {
        rows.sort((a, b) => b.score - a.score || b.materials - a.materials || a.name.localeCompare(b.name));
        return { rows: rows.slice(0, 50), source: "admin" };
      }
    }
  } catch {
    // Fall back to paginated collection scan if contributionStats index/collection is not ready yet.
  }

  const [posts, materials] = await Promise.all([
    fetchPublishedContributions("forumPosts"),
    fetchPublishedContributions("materials"),
  ]);

  const contributorIds = new Set<string>();
  for (const item of [...posts, ...materials]) {
    if (typeof item.authorId === "string" && item.authorId.trim()) {
      contributorIds.add(item.authorId.trim());
    }
  }

  const profilesByUid = await fetchProfilesByUid([...contributorIds]);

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
