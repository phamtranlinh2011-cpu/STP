import { AI_DAILY_LIMIT_FREE } from "./firebase/onboarding-helpers.mjs";

export function computeNextUsageCount(currentCount) {
  const numeric = Number(currentCount ?? 0);
  if (!Number.isInteger(numeric) || numeric < 0) {
    throw new Error("Invalid AI quota state");
  }
  return numeric + 1;
}

export function computeRefundedUsageCount(currentCount) {
  const numeric = Number(currentCount ?? 0);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    return 0;
  }
  return numeric - 1;
}

export function buildAiUsageSummary({ used, isPremium, freeLimit = AI_DAILY_LIMIT_FREE }) {
  const safeUsed = Number.isFinite(Number(used)) ? Math.max(0, Math.floor(Number(used))) : 0;
  if (isPremium) {
    return { used: safeUsed, limit: null, remaining: null };
  }
  const safeLimit = Math.max(1, Math.floor(Number(freeLimit) || AI_DAILY_LIMIT_FREE));
  return {
    used: safeUsed,
    limit: safeLimit,
    remaining: Math.max(0, safeLimit - safeUsed),
  };
}
