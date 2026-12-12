export declare const BOOTSTRAPPED_SUPER_ADMIN_EMAIL: string;
export declare const BOOTSTRAPPED_SUPER_ADMIN_EMAILS: readonly string[];
export declare const TERMS_VERSION: string;

export declare const VERIFICATION_STATUS: {
  readonly PENDING: "pending";
  readonly PENDING_EMAIL: "pending_email";
  readonly EMAIL_VERIFIED: "email_verified";
  readonly PENDING_REVIEW: "pending_review";
  readonly STUDENT_VERIFIED: "student_verified";
};

export declare const ACTIVE_COMMUNITY_VERIFICATION_STATUSES: readonly string[];

export declare type UserRank = "free" | "premium";

export declare const USER_RANK: {
  readonly FREE: "free";
  readonly PREMIUM: "premium";
};

export declare const BOOKMARK_LIMITS: {
  readonly free: 8;
  readonly premium: 30;
};

export declare const AI_DAILY_LIMIT_FREE: 2;
export declare const PREMIUM_MONTHLY_PRICE_VND: 20000;

export declare function normalizeUserRank(value: unknown): UserRank;
export declare function getBookmarkLimitForRank(rank: unknown): number;
export declare function isPremiumToolPricing(pricing: unknown): boolean;

export declare const DEFAULT_USER_PREFERENCES: {
  readonly theme: "light";
  readonly locale: "vi";
  readonly emailNotifications: boolean;
  readonly drlReminders: boolean;
  readonly notifyLikes: boolean;
  readonly notifyComments: boolean;
  readonly notifyFollows: boolean;
  readonly notifyAnnouncements: boolean;
  readonly reducedMotion: boolean;
  readonly compactMode: boolean;
  readonly fontScale: "normal";
};

export declare function isBootstrappedSuperAdminIdentity(
  email?: string | null,
  emailVerified?: boolean,
): boolean;

export declare function resolveAdminRole(params: {
  tokenRole?: unknown;
  adminDocRole?: unknown;
  email?: string | null;
  emailVerified?: boolean;
  mustChangePassword?: boolean;
}): "admin" | "super_admin" | null;

export declare function formatMemberId(counter: number): string;
export declare function deriveCandidateMemberIds(uid: string, attemptCount?: number): string[];
export declare function isFallbackStudentId(studentId?: string | null): boolean;
export declare function isCommunityVerifiedStatus(status: unknown): boolean;
export declare function isOfficialStudentVerifiedStatus(status: unknown): boolean;
export declare function resolveSyncedVerificationStatus(params: {
  studentId?: string | null;
  currentStatus?: unknown;
}): "email_verified" | "pending_review" | "student_verified";
export declare function isActivePrivateUserData(data: Record<string, unknown> | null | undefined): boolean;
export declare function maskStudentId(raw: string): string;
export declare function deriveFallbackUsername(email?: string | null, uid?: string): string;
export declare function deriveFallbackStudentId(uid: string): string;
export declare function normalizeDisplayName(raw?: string | null, email?: string | null): string;
export declare function getFirebaseErrorCode(error: unknown): string;
export declare function isPermissionDeniedError(error: unknown): boolean;
