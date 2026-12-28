import type { User } from "firebase/auth";
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  DEFAULT_USER_PREFERENCES,
  TERMS_VERSION,
  VERIFICATION_STATUS,
  deriveFallbackStudentId,
  deriveFallbackUsername,
  formatMemberId,
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
  maskStudentId,
  normalizeDisplayName,
  resolveAdminRole,
  resolveSyncedVerificationStatus,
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

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function buildOnboardingResultFromUserData(
  currentUser: User,
  userData: Record<string, unknown>,
  memberId: string,
): ClientOnboardingResult {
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
}

async function findAvailableMemberId(
  db: Firestore,
  startCount: number,
  maxProbes = 25,
): Promise<{ counterNumber: number; memberId: string }> {
  let candidateNum = Math.max(1, startCount + 1);
  for (let attempt = 0; attempt < maxProbes; attempt += 1) {
    if (!Number.isInteger(candidateNum) || candidateNum < 1 || candidateNum > 999_999) {
      throw new Error("Đã đạt giới hạn mã thành viên.");
    }
    const candidateId = formatMemberId(candidateNum);
    const isFree = await getDoc(doc(db, "publicProfiles", candidateId))
      .then((snap) => !snap.exists())
      .catch(() => false);
    if (isFree) {
      return { counterNumber: candidateNum, memberId: candidateId };
    }
    candidateNum += 1;
  }
  throw new Error("Không thể cấp mã thành viên mới. Vui lòng thử lại.");
}

async function runClientAtomicOnboarding(
  db: Firestore,
  currentUser: User,
): Promise<ClientOnboardingResult> {
  const uid = currentUser.uid;
  const userRef = doc(db, "users", uid);
  const privateRef = doc(db, "privateUsers", uid);
  const pendingRef = doc(db, "pendingRegistrations", uid);
  const counterRef = doc(db, "counters", "memberId");

  const [existingUserSnap, pendingSnap] = await Promise.all([
    getDoc(userRef),
    getDoc(pendingRef).catch(() => null),
  ]);

  if (existingUserSnap.exists()) {
    const existingData = existingUserSnap.data();
    if (existingData.status === "suspended") {
      throw new MemberAccountGateError(
        "suspended",
        "Tài khoản STP đang bị tạm khóa. Vui lòng liên hệ quản trị viên.",
      );
    }
    const existingMemberId =
      typeof existingData.memberId === "string" && /^[0-9]{6}$/.test(existingData.memberId) && existingData.memberId !== "000000"
        ? existingData.memberId
        : "";
    if (existingData.status === "active" && existingMemberId) {
      return buildOnboardingResultFromUserData(currentUser, existingData, existingMemberId);
    }
    throw new MemberAccountGateError(
      "incomplete_profile",
      "Hồ sơ thành viên chưa hoàn tất. Vui lòng liên hệ quản trị viên.",
    );
  }

  const pendingData = pendingSnap?.exists() ? pendingSnap.data() : null;
  const email = (currentUser.email || "").trim().toLowerCase();
  if (!email) {
    throw new MemberAccountGateError(
      "incomplete_profile",
      "Không tìm thấy địa chỉ Gmail trên tài khoản đăng nhập.",
    );
  }
  const hasPendingRegistration = Boolean(pendingData);
  const rawFullName =
    (typeof pendingData?.fullName === "string" ? pendingData.fullName : undefined)
    || currentUser.displayName;
  const fullName = normalizeDisplayName(rawFullName, email);

  const rawPendingUsername =
    typeof pendingData?.username === "string" ? pendingData.username.trim().toLowerCase() : "";
  const baseUsername =
    rawPendingUsername && /^[a-z0-9_.]{3,20}$/.test(rawPendingUsername)
      ? rawPendingUsername
      : deriveFallbackUsername(email, uid);

  const rawPendingStudentId =
    typeof pendingData?.studentId === "string" ? pendingData.studentId.trim().toUpperCase() : "";
  const studentId =
    rawPendingStudentId && /^[A-Z0-9-]{5,20}$/.test(rawPendingStudentId)
      ? rawPendingStudentId
      : deriveFallbackStudentId(uid);

  const usernameCandidates = [baseUsername];
  if (!hasPendingRegistration) {
    const uidTail = uid.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6) || "stp";
    for (let i = 1; i <= 3; i += 1) {
      const suffix = `${uidTail}${i}`.slice(0, 6);
      const next = `${baseUsername.slice(0, 20 - suffix.length)}${suffix}`;
      if (/^[a-z0-9_.]{3,20}$/.test(next) && !usernameCandidates.includes(next)) {
        usernameCandidates.push(next);
      }
    }
  }

  const studentIdClaimHash = await sha256Hex(studentId);
  const isBootstrapped = isBootstrappedSuperAdminIdentity(email, currentUser.emailVerified);
  const resolvedRole: "member" | "super_admin" = isBootstrapped ? "super_admin" : "member";
  const resolvedVerificationStatus = resolveSyncedVerificationStatus({
    studentId,
    currentStatus: undefined,
  });
  const isOfficialStudentVerified =
    resolvedVerificationStatus === VERIFICATION_STATUS.STUDENT_VERIFIED;
  const accountType = isBootstrapped
    ? "administrator"
    : currentUser.providerData.some((item) => item.providerId === "password")
      ? "email_password"
      : "google";

  let lastError: unknown = null;
  for (let uIdx = 0; uIdx < usernameCandidates.length; uIdx += 1) {
    const candidateUsername = usernameCandidates[uIdx];
    const usernameClaimHash = await sha256Hex(candidateUsername);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const preCounterSnap = await getDoc(counterRef);
        const preCurrent =
          preCounterSnap.exists() && typeof preCounterSnap.data()?.current === "number"
            ? Math.max(0, Math.floor(preCounterSnap.data()!.current))
            : 0;
        const allocated = await findAvailableMemberId(db, preCurrent);

        const result = await runTransaction(db, async (tx) => {
          const txCounterSnap = await tx.get(counterRef);
          const txCurrent =
            txCounterSnap.exists() && typeof txCounterSnap.data()?.current === "number"
              ? Math.max(0, Math.floor(txCounterSnap.data()!.current))
              : 0;
          if (txCurrent !== preCurrent) {
            throw new Error("RETRY_MEMBER_COUNTER");
          }

          const now = serverTimestamp();
          tx.set(counterRef, {
            current: allocated.counterNumber,
            lastMemberId: allocated.memberId,
            updatedAt: now,
          });
          tx.set(doc(db, "clientUsernameClaims", usernameClaimHash), {
            uid,
            createdAt: now,
          });
          tx.set(doc(db, "clientStudentIdClaims", studentIdClaimHash), {
            uid,
            createdAt: now,
          });
          tx.set(privateRef, {
            email,
            studentId,
            accountType,
            verificationStatus: resolvedVerificationStatus,
            termsVersion: TERMS_VERSION,
            termsAcceptedAt: now,
            emailVerifiedAt: now,
          });
          tx.set(userRef, {
            memberId: allocated.memberId,
            fullName,
            username: candidateUsername,
            studentIdMasked: maskStudentId(studentId),
            role: resolvedRole,
            rank: "free",
            status: "active",
            studentVerified: isOfficialStudentVerified,
            bio: "",
            receivedLikesCount: 0,
            profileVisibility: "members",
            preferences: DEFAULT_USER_PREFERENCES,
            createdAt: now,
            updatedAt: now,
            emailVerifiedAt: now,
          });
          tx.set(doc(db, "publicProfiles", allocated.memberId), {
            memberId: allocated.memberId,
            uid,
            fullName,
            username: candidateUsername,
            bio: "",
            profileVisibility: "members",
            role: resolvedRole,
            rank: "free",
            emailVerified: true,
            studentVerified: isOfficialStudentVerified,
            createdAt: now,
            updatedAt: now,
          });
          if (pendingSnap?.exists()) {
            tx.delete(pendingRef);
          }

          return {
            memberId: allocated.memberId,
            role: resolvedRole,
            rank: "free" as UserRank,
            status: "active" as const,
            fullName,
            preferences: DEFAULT_USER_PREFERENCES,
          };
        });
        return result;
      } catch (error) {
        lastError = error;
        if (error instanceof Error && error.message === "RETRY_MEMBER_COUNTER") {
          continue;
        }
        // Re-check if the profile was created by a concurrent tab/listener.
        const latestUser = await getDoc(userRef).catch(() => null);
        if (latestUser?.exists()) {
          const data = latestUser.data();
          const mId =
            typeof data.memberId === "string" && /^[0-9]{6}$/.test(data.memberId) && data.memberId !== "000000"
              ? data.memberId
              : "";
          if (data.status === "suspended") {
            throw new MemberAccountGateError(
              "suspended",
              "Tài khoản STP đang bị tạm khóa. Vui lòng liên hệ quản trị viên.",
            );
          }
          if (data.status === "active" && mId) {
            return buildOnboardingResultFromUserData(currentUser, data, mId);
          }
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? new MemberAccountGateError(
      "incomplete_profile",
      hasPendingRegistration
        ? "Username hoặc mã sinh viên đã được sử dụng, hoặc không thể khởi tạo hồ sơ ngay lúc này."
        : "Không thể khởi tạo hồ sơ thành viên lúc này. Vui lòng thử lại sau.",
    )
    : new MemberAccountGateError(
      "incomplete_profile",
      "Không thể khởi tạo hồ sơ thành viên lúc này. Vui lòng thử lại sau.",
    );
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

    if (await isFirebaseAdminAvailable()) {
      const token = await currentUser.getIdToken();
      const response = await fetch("/api/account/sync", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      });

      if (response.ok) {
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
        return buildOnboardingResultFromUserData(currentUser, userData, memberId);
      }

      if (response.status !== 503) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new MemberAccountGateError(
          "incomplete_profile",
          body?.message || "Không thể kích hoạt tài khoản thành viên qua máy chủ.",
        );
      }
    }

    return runClientAtomicOnboarding(db, currentUser);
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
