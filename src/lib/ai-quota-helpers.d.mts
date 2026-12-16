export interface AiUsageSummary {
  used: number;
  limit: number | null;
  remaining: number | null;
}

export function computeNextUsageCount(currentCount: unknown): number;
export function computeRefundedUsageCount(currentCount: unknown): number;
export function buildAiUsageSummary(params: {
  used: number;
  isPremium: boolean;
  freeLimit?: number;
}): AiUsageSummary;
