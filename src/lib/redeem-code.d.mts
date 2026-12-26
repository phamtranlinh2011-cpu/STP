export const REDEEM_CODE_MAX_LENGTH: number;
export const REDEEM_CODE_MAX_SLOTS: number;
export const REDEEM_CODE_PATTERN: RegExp;

export type RedeemDurationKey =
  | "1d"
  | "3d"
  | "5d"
  | "1w"
  | "3w"
  | "2mo"
  | "3mo"
  | "6mo"
  | "1y"
  | "unlimited";

export type RedeemExpiryKey =
  | "3h"
  | "6h"
  | "12h"
  | "3d"
  | "1w"
  | "2w"
  | "1mo"
  | "unlimited";

export type RedeemOption<K extends string = string> = {
  key: K;
  seconds: number | null;
  labelVi: string;
  labelEn: string;
};

export const REDEEM_DURATION_OPTIONS: ReadonlyArray<RedeemOption<RedeemDurationKey>>;
export const REDEEM_EXPIRY_OPTIONS: ReadonlyArray<RedeemOption<RedeemExpiryKey>>;

export function normalizeRedeemCodeInput(raw: unknown): string;
export function isValidRedeemCode(raw: unknown): boolean;
export function getRedeemDurationOption(key: string): RedeemOption<RedeemDurationKey> | null;
export function getRedeemExpiryOption(key: string): RedeemOption<RedeemExpiryKey> | null;
export function parseRedeemSlots(raw: unknown): number | null;
export function toMillisOrNull(value: unknown): number | null;
export function resolveEffectiveUserRank(
  rank: unknown,
  premiumExpiresAt: unknown,
  nowMs?: number,
): "free" | "premium";
export function computeGrantedPremiumExpiresAtMs(params: {
  currentRank: unknown;
  currentExpiresAt: unknown;
  durationSeconds: number | null;
  nowMs?: number;
}): number | null;
export function isRedeemCodeExpired(expiresAt: unknown, nowMs?: number): boolean;
