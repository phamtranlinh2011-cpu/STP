import type { UserRank } from "./firebase/onboarding-helpers.mjs";

export type RankingContributionInput = {
  authorId?: string;
  authorName?: string;
};

export type RankingProfileInput = {
  fullName?: string;
  memberId?: string;
  rank?: unknown;
  premiumExpiresAt?: unknown;
  status?: string;
};

export type RankingRow = {
  uid: string;
  name: string;
  memberId: string | null;
  rank: UserRank;
  posts: number;
  materials: number;
  score: number;
};

export function computeContributionRanking(
  posts: readonly RankingContributionInput[],
  materials: readonly RankingContributionInput[],
  profilesByUid?: Record<string, RankingProfileInput | undefined>,
  maxRows?: number,
): RankingRow[];
