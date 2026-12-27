import { resolveEffectiveUserRank } from "./redeem-code.mjs";

export function computeContributionRanking(posts, materials, profilesByUid = {}, maxRows = 50) {
  const scores = new Map();

  const record = (item, kind) => {
    const uid = typeof item?.authorId === "string" ? item.authorId.trim() : "";
    const fallbackName = typeof item?.authorName === "string" ? item.authorName.trim() : "";
    if (!uid || !fallbackName) return;

    const profile = profilesByUid && typeof profilesByUid === "object" ? profilesByUid[uid] : undefined;
    if (profile && profile.status && profile.status !== "active") return;

    const existing = scores.get(uid) || {
      uid,
      name: (typeof profile?.fullName === "string" && profile.fullName.trim()) || fallbackName,
      memberId: typeof profile?.memberId === "string" && /^\d{6}$/.test(profile.memberId) ? profile.memberId : null,
      rank: resolveEffectiveUserRank(profile?.rank, profile?.premiumExpiresAt),
      posts: 0,
      materials: 0,
      score: 0,
    };

    if (typeof profile?.fullName === "string" && profile.fullName.trim()) {
      existing.name = profile.fullName.trim();
    } else {
      existing.name = fallbackName;
    }

    if (kind === "post") existing.posts += 1;
    else existing.materials += 1;

    existing.score = Math.min(existing.posts, 10) * 2 + existing.materials * 10;
    scores.set(uid, existing);
  };

  for (const post of Array.isArray(posts) ? posts : []) {
    record(post, "post");
  }
  for (const material of Array.isArray(materials) ? materials : []) {
    record(material, "material");
  }

  return [...scores.values()]
    .sort((a, b) => b.score - a.score || b.materials - a.materials || a.name.localeCompare(b.name))
    .slice(0, Math.max(1, Number(maxRows) || 50));
}
