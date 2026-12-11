export declare const BOOTSTRAPPED_SUPER_ADMIN_EMAIL: string;
export declare const BOOTSTRAPPED_SUPER_ADMIN_EMAILS: readonly string[];
export declare const TERMS_VERSION: string;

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
export declare function maskStudentId(raw: string): string;
export declare function deriveFallbackUsername(email?: string | null, uid?: string): string;
export declare function deriveFallbackStudentId(uid: string): string;
export declare function normalizeDisplayName(raw?: string | null, email?: string | null): string;
export declare function hashClientUsernameClaim(username: string): Promise<string>;
export declare function hashClientStudentIdClaim(studentId: string): Promise<string>;
export declare function getFirebaseErrorCode(error: unknown): string;
export declare function isPermissionDeniedError(error: unknown): boolean;

