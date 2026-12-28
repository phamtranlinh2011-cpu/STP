import type { User } from "firebase/auth";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  DEFAULT_USER_PREFERENCES,
  TERMS_VERSION,
  deriveFallbackStudentId,
  deriveFallbackUsername,
  formatMemberId,
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
  maskStudentId,
  normalizeDisplayName,
  resolveAdminRole,
  type UserRank,
} from "./onboarding-helpers.mjs";
import { resolveEffectiveUserRank } from "../redeem-code.mjs";
import { isFirebaseAdminAvailable } from "../server-capabilities";

export {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  DEFAULT_USER_PREFERENCES,
  TERMS_VERSION,
  deriveFallbackStudentId,
  deriveFallbackUsername,
  formatMemberId,
  isBootstrappedSuperAdminIdentity,
  maskStudentId,
  normalizeDisplayName,
  resolveAdminRole,
};

export type ClientOnboardingResult = {
  memberId: string;
  role: "member" | "admin" | "super_admin";
  rank: UserRank;
  status: "active" | "suspended";
  fullName: string;
  preferences?: Record<string, unknown>;
};

export function isCompletePrivateUserRecord(data: Record<string, unknown> | null | undefined): boolean {
  return isActivePrivateUserData(data);
}

const inFlightOnboarding = new Map<string, Promise<ClientOnboardingResult>>();

export class ClientClaimConflictError extends Error {
  readonly field: "username" | "studentId";

  constructor(field: "username" | "studentId", message: string) {
    super(message);
    this.name = "ClientClaimConflictError";
    this.field = field;
  }
}

export type MemberAccountGateReason =
  | "unverified_email"
  | "must_change_password"
  | "suspended"
  | "incomplete_profile"
  | "permission_denied";

export class MemberAccountGateError extends Error {
  readonly reason: MemberAccountGateReason;

  constructor(reason: MemberAccountGateReason, message: string) {
    super(message);
    this.name = "MemberAccountGateError";
    this.reason = reason;
  }
}

export async function savePendingRegistrationDraft(
  db: Firestore,
  uid: string,
  params: { fullName: string; username: string; studentId: string },
): Promise<void> {
  await setDoc(doc(db, "pendingRegistrations", uid), {
    fullName: params.fullName,
    username: params.username,
    studentId: params.studentId,
    studentIdMasked: maskStudentId(params.studentId),
    createdAt: serverTimestamp(),
  });
}

export async function ensureClientMemberOnboarding(
  db: Firestore,
  currentUser: User,
): Promise<ClientOnboardingResult> {
  if (!currentUser.emailVerified) {
    throw new Error("Vui lòng xác minh email trước khi kích hoạt tài khoản.");
  }

  const uid = currentUser.uid;
  const existingInFlight = inFlightOnboarding.get(uid);
  if (existingInFlight) {
    return existingInFlight;
  }

  const task = (async (): Promise<ClientOnboardingResult> => {
    try {
      const tokenResult = await currentUser.getIdTokenResult();
      if (tokenResult.claims.email_verified !== true) {
        await currentUser.getIdToken(true);
      }
    } catch {
      // Proceed with current token if refresh check fails transiently.
    }

    if (!(await isFirebaseAdminAvailable())) {
      throw new MemberAccountGateError(
        "incomplete_profile",
        "Dịch vụ kích hoạt tài khoản trên máy chủ tạm thời chưa khả dụng. Vui lòng thử lại sau.",
      );
    }

    const token = await currentUser.getIdToken();
    const response = await fetch("/api/account/sync", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      throw new MemberAccountGateError(
        "incomplete_profile",
        body?.message || "Không thể kích hoạt tài khoản thành viên qua máy chủ.",
      );
    }

    const userSnap = await getDoc(doc(db, "users", uid));
    const userData = userSnap.exists() ? userSnap.data() : null;
    const memberId =
      typeof userData?.memberId === "string" && /^[0-9]{6}$/.test(userData.memberId) && userData.memberId !== "000000"
        ? userData.memberId
        : "";
    if (!userData || !memberId) {
      throw new MemberAccountGateError(
        "incomplete_profile",
        "Không thể tải mã thành viên sau khi đồng bộ tài khoản.",
      );
    }
    const role: "member" | "admin" | "super_admin" =
      userData.role === "super_admin" || userData.role === "admin"
        ? userData.role
        : isBootstrappedSuperAdminIdentity(currentUser.email, currentUser.emailVerified)
          ? "super_admin"
          : "member";
    return {
      memberId,
      role,
      rank: resolveEffectiveUserRank(userData.rank, userData.premiumExpiresAt),
      status: userData.status === "suspended" ? "suspended" : "active",
      fullName: normalizeDisplayName(
        typeof userData.fullName === "string" ? userData.fullName : currentUser.displayName,
        currentUser.email,
      ),
      preferences: (userData.preferences as Record<string, unknown> | undefined) ?? DEFAULT_USER_PREFERENCES,
    };
  })().finally(() => {
    if (inFlightOnboarding.get(uid) === task) {
      inFlightOnboarding.delete(uid);
    }
  });

  inFlightOnboarding.set(uid, task);
  return task;
}

export type VerifiedMemberActor = {
  memberId: string;
  authorName: string;
  role: "member" | "admin" | "super_admin";
};

/**
 * Ensures the signed-in user has a refreshed verified token, no pending forced password change,
 * an active users/{uid} document, complete privateUsers/{uid} (or admin role), and returns the
 * exact `users/{uid}.fullName` string required by Firestore security rules (`memberName(uid)`).
 */
export async function ensureVerifiedMemberActor(
  db: Firestore,
  currentUser: User,
  isEn = false,
  options?: { requireMemberId?: boolean },
): Promise<VerifiedMemberActor> {
  const requireMemberId = options?.requireMemberId ?? true;
  if (!currentUser.emailVerified) {
    await currentUser.reload().catch(() => undefined);
  }
  if (!currentUser.emailVerified) {
    throw new MemberAccountGateError(
      "unverified_email",
      isEn ? "Verify your email before continuing." : "Vui lòng xác minh email trước khi tiếp tục.",
    );
  }

  try {
    let tokenResult = await currentUser.getIdTokenResult();
    if (tokenResult.claims.email_verified !== true) {
      tokenResult = await currentUser.getIdTokenResult(true);
    }
    if (tokenResult.claims.mustChangePassword === true) {
      throw new MemberAccountGateError(
        "must_change_password",
        isEn
          ? "You must complete your password change in Settings before posting or interacting."
          : "Bạn cần đổi mật khẩu tạm thời trong mục Cài đặt trước khi đăng bài hoặc tương tác.",
      );
    }
  } catch (caught) {
    if (caught instanceof MemberAccountGateError) {
      throw caught;
    }
  }

  const uid = currentUser.uid;
  const userRef = doc(db, "users", uid);
  const [initialUserSnap, privateSnap, adminSnap] = await Promise.all([
    getDoc(userRef),
    getDoc(doc(db, "privateUsers", uid)).catch(() => null),
    getDoc(doc(db, "admins", uid)).catch(() => null),
  ]);
  let userSnap = initialUserSnap;

  if (userSnap.exists() && userSnap.data()?.status === "suspended") {
    throw new MemberAccountGateError(
      "suspended",
      isEn
        ? "Your STP account is suspended. Please contact an administrator."
        : "Tài khoản STP của bạn đang bị tạm khóa. Vui lòng liên hệ quản trị viên.",
    );
  }

  const userData = userSnap.exists() ? userSnap.data() : null;
  const rawMemberId =
    typeof userData?.memberId === "string" && /^[0-9]{6}$/.test(userData.memberId) && userData.memberId !== "000000"
      ? userData.memberId
      : null;
  const storedFullName = typeof userData?.fullName === "string" ? userData.fullName : "";
  const validStoredName =
    storedFullName.length >= 1
    && storedFullName.length <= 60
    && storedFullName.trim() === storedFullName;

  const adminRole = adminSnap?.exists() ? adminSnap.data()?.role : null;
  const hasAdminDoc = adminRole === "admin" || adminRole === "super_admin";
  const isBootstrapped = isBootstrappedSuperAdminIdentity(currentUser.email, currentUser.emailVerified);
  const privateOk = Boolean(privateSnap?.exists() && isCompletePrivateUserRecord(privateSnap.data()));

  let publicVerifiedOk = false;
  if (rawMemberId) {
    const publicSnap = await getDoc(doc(db, "publicProfiles", rawMemberId)).catch(() => null);
    publicVerifiedOk = Boolean(
      publicSnap?.exists()
      && publicSnap.data()?.uid === uid
      && publicSnap.data()?.emailVerified === true,
    );
  }

  let onboarded: ClientOnboardingResult | null = null;
  const hasAdminPriv = hasAdminDoc || isBootstrapped;
  const needsMemberId = requireMemberId || !hasAdminPriv;
  if (
    !userSnap.exists()
    || userData?.status !== "active"
    || (needsMemberId && (!rawMemberId || !publicVerifiedOk))
    || !validStoredName
    || (!privateOk && !hasAdminPriv)
  ) {
    try {
      onboarded = await ensureClientMemberOnboarding(db, currentUser);
      userSnap = await getDoc(userRef);
    } catch (err) {
      if (
        !requireMemberId
        && hasAdminPriv
        && userSnap.exists()
        && userData?.status === "active"
        && validStoredName
      ) {
        onboarded = null;
      } else {
        throw err;
      }
    }
  }

  if (!userSnap.exists()) {
    throw new MemberAccountGateError(
      "incomplete_profile",
      isEn
        ? "Your member profile is still being initialized. Please try again in a moment."
        : "Hồ sơ thành viên chưa sẵn sàng. Vui lòng thử lại sau giây lát.",
    );
  }

  const latestUserData = userSnap.data();
  if (latestUserData.status === "suspended") {
    throw new MemberAccountGateError(
      "suspended",
      isEn
        ? "Your STP account is suspended. Please contact an administrator."
        : "Tài khoản STP của bạn đang bị tạm khóa. Vui lòng liên hệ quản trị viên.",
    );
  }
  if (latestUserData.status !== "active") {
    throw new MemberAccountGateError(
      "incomplete_profile",
      isEn
        ? "Your account is not active yet. Please refresh and try again."
        : "Tài khoản chưa được kích hoạt đầy đủ. Vui lòng tải lại trang và thử lại.",
    );
  }

  const finalMemberId =
    typeof latestUserData.memberId === "string" && /^[0-9]{6}$/.test(latestUserData.memberId) && latestUserData.memberId !== "000000"
      ? latestUserData.memberId
      : onboarded?.memberId || "";
  if (requireMemberId && !finalMemberId) {
    throw new MemberAccountGateError(
      "incomplete_profile",
      isEn
        ? "Member ID is not assigned yet. Please reload the page."
        : "Tài khoản chưa được cấp mã thành viên. Vui lòng tải lại trang.",
    );
  }

  let finalAuthorName = typeof latestUserData.fullName === "string" ? latestUserData.fullName : "";
  if (finalAuthorName.length < 1 || finalAuthorName.length > 60) {
    finalAuthorName = normalizeDisplayName(finalAuthorName || currentUser.displayName, currentUser.email);
  }

  const role: "member" | "admin" | "super_admin" =
    latestUserData.role === "super_admin" || latestUserData.role === "admin"
      ? latestUserData.role
      : isBootstrapped
        ? "super_admin"
        : "member";

  return {
    memberId: finalMemberId,
    authorName: finalAuthorName,
    role,
  };
}
