export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = "deffqsqw@gmail.com";
export const BOOTSTRAPPED_SUPER_ADMIN_EMAILS = [
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  "lyhoanggiabao2008@gmail.com",
];
export const TERMS_VERSION = "2026-12-08";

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

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashClientUsernameClaim(username) {
  const normalized = String(username || "").trim().toLowerCase();
  return sha256Hex(`stp-client-username:${normalized}`);
}

export async function hashClientStudentIdClaim(studentId) {
  const normalized = String(studentId || "").trim().toUpperCase();
  return sha256Hex(`stp-client-student-id:${normalized}`);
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

