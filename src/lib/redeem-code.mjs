export const REDEEM_CODE_MAX_LENGTH = 15;
export const REDEEM_CODE_MAX_SLOTS = 100000;
export const REDEEM_CODE_PATTERN = /^[A-Z0-9_-]{1,15}$/;

export const REDEEM_DURATION_OPTIONS = [
  { key: "1d", seconds: 86400, labelVi: "1 ngày", labelEn: "1 day" },
  { key: "3d", seconds: 3 * 86400, labelVi: "3 ngày", labelEn: "3 days" },
  { key: "5d", seconds: 5 * 86400, labelVi: "5 ngày", labelEn: "5 days" },
  { key: "1w", seconds: 7 * 86400, labelVi: "1 tuần", labelEn: "1 week" },
  { key: "3w", seconds: 21 * 86400, labelVi: "3 tuần", labelEn: "3 weeks" },
  { key: "2mo", seconds: 60 * 86400, labelVi: "2 tháng", labelEn: "2 months" },
  { key: "3mo", seconds: 90 * 86400, labelVi: "3 tháng", labelEn: "3 months" },
  { key: "6mo", seconds: 180 * 86400, labelVi: "6 tháng", labelEn: "6 months" },
  { key: "1y", seconds: 365 * 86400, labelVi: "1 năm", labelEn: "1 year" },
  { key: "unlimited", seconds: null, labelVi: "không giới hạn", labelEn: "unlimited" },
];

export const REDEEM_EXPIRY_OPTIONS = [
  { key: "3h", seconds: 3 * 3600, labelVi: "3 giờ", labelEn: "3 hours" },
  { key: "6h", seconds: 6 * 3600, labelVi: "6 giờ", labelEn: "6 hours" },
  { key: "12h", seconds: 12 * 3600, labelVi: "12 giờ", labelEn: "12 hours" },
  { key: "3d", seconds: 3 * 86400, labelVi: "3 ngày", labelEn: "3 days" },
  { key: "1w", seconds: 7 * 86400, labelVi: "1 tuần", labelEn: "1 week" },
  { key: "2w", seconds: 14 * 86400, labelVi: "2 tuần", labelEn: "2 weeks" },
  { key: "1mo", seconds: 30 * 86400, labelVi: "1 tháng", labelEn: "1 month" },
  { key: "unlimited", seconds: null, labelVi: "không giới hạn", labelEn: "unlimited" },
];

const DURATION_MAP = new Map(REDEEM_DURATION_OPTIONS.map((item) => [item.key, item]));
const EXPIRY_MAP = new Map(REDEEM_EXPIRY_OPTIONS.map((item) => [item.key, item]));

export function normalizeRedeemCodeInput(raw) {
  return String(raw ?? "").trim().toUpperCase();
}

export function isValidRedeemCode(raw) {
  return REDEEM_CODE_PATTERN.test(normalizeRedeemCodeInput(raw));
}

export function getRedeemDurationOption(key) {
  return DURATION_MAP.get(String(key ?? "")) || null;
}

export function getRedeemExpiryOption(key) {
  return EXPIRY_MAP.get(String(key ?? "")) || null;
}

export function parseRedeemSlots(raw) {
  const cleaned = String(raw ?? "").trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number.parseInt(cleaned, 10);
  if (!Number.isSafeInteger(num) || num < 1 || num > REDEEM_CODE_MAX_SLOTS) return null;
  return num;
}

export function toMillisOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "object") {
    if (typeof value.toMillis === "function") {
      const ms = value.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof value.toDate === "function") {
      const date = value.toDate();
      if (date instanceof Date && Number.isFinite(date.getTime())) return date.getTime();
    }
    if (typeof value.seconds === "number" && Number.isFinite(value.seconds)) {
      return value.seconds * 1000;
    }
  }
  return null;
}

export function resolveEffectiveUserRank(rank, premiumExpiresAt, nowMs = Date.now()) {
  const normalized = typeof rank === "string" ? rank.trim().toLowerCase() : "free";
  if (normalized !== "premium") return "free";
  const expiresMs = toMillisOrNull(premiumExpiresAt);
  if (expiresMs === null) return "premium";
  return expiresMs > nowMs ? "premium" : "free";
}

export function computeGrantedPremiumExpiresAtMs({
  currentRank,
  currentExpiresAt,
  durationSeconds,
  nowMs = Date.now(),
}) {
  if (durationSeconds === null || durationSeconds === undefined) return null;
  const secs = Number(durationSeconds);
  if (!Number.isFinite(secs) || secs <= 0) return null;
  const currentExpMs = toMillisOrNull(currentExpiresAt);
  const hasActiveTimedPremium =
    String(currentRank || "").trim().toLowerCase() === "premium"
    && currentExpMs !== null
    && currentExpMs > nowMs;
  const baseMs = hasActiveTimedPremium ? currentExpMs : nowMs;
  return baseMs + Math.round(secs * 1000);
}

export function isRedeemCodeExpired(expiresAt, nowMs = Date.now()) {
  const expiresMs = toMillisOrNull(expiresAt);
  if (expiresMs === null) return false;
  return expiresMs <= nowMs;
}
