export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = "deffqsqw@gmail.com";
export const BOOTSTRAPPED_SUPER_ADMIN_EMAILS = [
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  "lyhoanggiabao2008@gmail.com",
];
export const TERMS_VERSION = "2026-12-08";

export const VERIFICATION_STATUS = {
  PENDING: "pending",
  PENDING_EMAIL: "pending_email",
  EMAIL_VERIFIED: "email_verified",
  PENDING_REVIEW: "pending_review",
  STUDENT_VERIFIED: "student_verified",
};

// Community-active states require verified email + accepted terms; student_verified is reserved
// exclusively for official/admin-reviewed student ID confirmation.
export const ACTIVE_COMMUNITY_VERIFICATION_STATUSES = [
  "email_verified",
  "pending_review",
  "student_verified",
  "verified",
];

export const USER_RANK = {
  FREE: "free",
  PREMIUM: "premium",
};

export const BOOKMARK_LIMITS = {
  free: 8,
  premium: 30,
};

export const AI_DAILY_LIMIT_FREE = 2;
export const PREMIUM_MONTHLY_PRICE_VND = 20000;

export function normalizeUserRank(value) {
  return typeof value === "string" && value.trim().toLowerCase() === USER_RANK.PREMIUM
    ? USER_RANK.PREMIUM
    : USER_RANK.FREE;
}

export function getBookmarkLimitForRank(rank) {
  return normalizeUserRank(rank) === USER_RANK.PREMIUM
    ? BOOKMARK_LIMITS.premium
    : BOOKMARK_LIMITS.free;
}

export function isPremiumToolPricing(pricing) {
  return typeof pricing === "string" && pricing.trim().toLowerCase() === "premium";
}

export const DEFAULT_USER_PREFERENCES = {
  theme: "light",
  locale: "vi",
  emailNotifications: false,
  drlReminders: false,
  notifyLikes: true,
  notifyComments: true,
  notifyFollows: true,
  notifyAnnouncements: true,
  reducedMotion: false,
  compactMode: false,
  fontScale: "normal",
};

export function isBootstrappedSuperAdminIdentity(email, emailVerified) {
  const normalized = String(email || "").trim().toLowerCase();
  return emailVerified === true && BOOTSTRAPPED_SUPER_ADMIN_EMAILS.includes(normalized);
}

export function resolveAdminRole(params) {
  if (!params || params.mustChangePassword === true || params.emailVerified !== true) return null;
  if (params.tokenRole === "super_admin" || params.tokenRole === "admin") return params.tokenRole;
  if (params.adminDocRole === "super_admin" || params.adminDocRole === "admin") return params.adminDocRole;
  if (isBootstrappedSuperAdminIdentity(params.email, params.emailVerified)) return "super_admin";
  return null;
}

export function formatMemberId(counter) {
  return String(Math.max(1, Math.floor(Number(counter) || 1))).padStart(6, "0");
}

export function deriveCandidateMemberIds(uid, attemptCount = 8) {
  const source = String(uid || "stp-member");
  let hash = 2166136261;
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const candidates = [];
  const seen = new Set();
  const count = Math.max(1, Math.min(20, Math.floor(Number(attemptCount) || 8)));
  for (let step = 0; step < count; step += 1) {
    const mixed = Math.imul((hash >>> 0) + step * 2654435761, 2246822519) >>> 0;
    const numeric = 100_000 + (mixed % 900_000);
    const formatted = String(numeric).padStart(6, "0");
    if (!seen.has(formatted)) {
      seen.add(formatted);
      candidates.push(formatted);
    }
  }
  return candidates;
}

export function isFallbackStudentId(studentId) {
  return /^EXT-/i.test(String(studentId || "").trim());
}

export function isCommunityVerifiedStatus(status) {
  return typeof status === "string" && ACTIVE_COMMUNITY_VERIFICATION_STATUSES.includes(status);
}

export function isOfficialStudentVerifiedStatus(status) {
  return status === VERIFICATION_STATUS.STUDENT_VERIFIED;
}

export function resolveSyncedVerificationStatus({ studentId, currentStatus }) {
  const cleanId = String(studentId || "").trim().toUpperCase();
  const hasSelfDeclaredStudentId = cleanId.length >= 5 && !isFallbackStudentId(cleanId);
  if (currentStatus === VERIFICATION_STATUS.STUDENT_VERIFIED && hasSelfDeclaredStudentId) {
    return VERIFICATION_STATUS.STUDENT_VERIFIED;
  }
  return hasSelfDeclaredStudentId
    ? VERIFICATION_STATUS.PENDING_REVIEW
    : VERIFICATION_STATUS.EMAIL_VERIFIED;
}

export function isActivePrivateUserData(data) {
  if (!data || typeof data !== "object") return false;
  return (
    isCommunityVerifiedStatus(data.verificationStatus)
    && Boolean(data.termsAcceptedAt)
    && typeof data.studentId === "string"
    && data.studentId.trim().length >= 5
  );
}

export function maskStudentId(raw) {
  const clean = String(raw || "").trim().toUpperCase();
  if (clean.length <= 4) return "****";
  return `${clean.slice(0, 2)}${"*".repeat(Math.max(2, clean.length - 4))}${clean.slice(-2)}`.slice(0, 20);
}

export function deriveFallbackUsername(email, uid) {
  const rawLocal = String(email || "").split("@")[0].toLowerCase().replace(/[^a-z0-9_.]/g, "");
  const suffix = String(uid || "stp").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4) || "01";
  let candidate = rawLocal.slice(0, 20);
  if (candidate.length < 3) {
    candidate = `${candidate || "stp"}${suffix}`.slice(0, 20);
  }
  if (candidate.length < 3) {
    candidate = `stp${suffix}`.slice(0, 20);
  }
  return candidate;
}

export function deriveFallbackStudentId(uid) {
  const cleanUid = String(uid || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 10);
  return `EXT-${cleanUid.padEnd(6, "0")}`.slice(0, 20);
}

export function normalizeDisplayName(raw, email) {
  const cleaned = String(raw || "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (cleaned.length >= 1) return cleaned;
  const emailName = String(email || "").split("@")[0].trim().slice(0, 60);
  return emailName || "STP Member";
}

export function getFirebaseErrorCode(error) {
  if (!error || typeof error !== "object") return "";
  if ("code" in error && typeof error.code === "string") {
    return error.code.trim().toLowerCase();
  }
  return "";
}

export function isPermissionDeniedError(error) {
  const code = getFirebaseErrorCode(error);
  if (code === "permission-denied" || code === "firestore/permission-denied") {
    return true;
  }
  if (error instanceof Error) {
    return /permission[-_\s]?denied|missing or insufficient permissions/i.test(error.message);
  }
  return false;
}
