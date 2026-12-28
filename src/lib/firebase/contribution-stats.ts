import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { resolveEffectiveUserRank } from "@/lib/redeem-code.mjs";

export const CONTRIBUTION_STATS_COLLECTION = "contributionStats";

export function computeContributionScore(posts: number, materials: number): number {
  const safePosts = Math.max(0, Math.floor(Number(posts) || 0));
  const safeMaterials = Math.max(0, Math.floor(Number(materials) || 0));
  return Math.min(safePosts, 10) * 2 + safeMaterials * 10;
}

export async function applyContributionDeltaInTransaction(
  tx: Transaction,
  db: Firestore,
  uid: string,
  delta: { posts?: number; materials?: number },
  fallbackName?: string,
): Promise<void> {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) return;

  const statsRef = db.collection(CONTRIBUTION_STATS_COLLECTION).doc(cleanUid);
  const userRef = db.collection("users").doc(cleanUid);
  const [statsSnap, userSnap] = await Promise.all([tx.get(statsRef), tx.get(userRef)]);

  const existing = statsSnap.exists ? (statsSnap.data() || {}) : {};
  const userData = userSnap.exists ? (userSnap.data() || {}) : {};

  const posts = Math.max(0, Math.floor(Number(existing.posts || 0)) + Math.trunc(Number(delta.posts || 0)));
  const materials = Math.max(0, Math.floor(Number(existing.materials || 0)) + Math.trunc(Number(delta.materials || 0)));
  const score = computeContributionScore(posts, materials);
  const name = (
    (typeof userData.fullName === "string" && userData.fullName.trim())
    || (typeof existing.name === "string" && existing.name.trim())
    || (typeof fallbackName === "string" && fallbackName.trim())
    || "Thành viên"
  ).slice(0, 60);
  const memberId = typeof userData.memberId === "string" && /^\d{6}$/.test(userData.memberId)
    ? userData.memberId
    : (typeof existing.memberId === "string" && /^\d{6}$/.test(existing.memberId) ? existing.memberId : null);
  const rank = resolveEffectiveUserRank(userData.rank, userData.premiumExpiresAt);

  if (posts === 0 && materials === 0) {
    if (statsSnap.exists) tx.delete(statsRef);
    return;
  }

  tx.set(statsRef, {
    uid: cleanUid,
    name,
    memberId,
    rank,
    posts,
    materials,
    score,
    updatedAt: FieldValue.serverTimestamp(),
  });
}

export async function adjustContributionStats(
  db: Firestore,
  uid: string,
  delta: { posts?: number; materials?: number },
  fallbackName?: string,
): Promise<void> {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) return;
  await db.runTransaction(async (tx) => {
    await applyContributionDeltaInTransaction(tx, db, cleanUid, delta, fallbackName);
  });
}
