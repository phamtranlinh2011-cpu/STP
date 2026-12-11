import type { User } from "firebase/auth";
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  DEFAULT_USER_PREFERENCES,
  TERMS_VERSION,
  deriveCandidateMemberIds,
  deriveFallbackStudentId,
  deriveFallbackUsername,
  formatMemberId,
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
  maskStudentId,
  normalizeDisplayName,
  resolveAdminRole,
  resolveSyncedVerificationStatus,
} from "./onboarding-helpers.mjs";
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
  extra?: { fullName?: string; username?: string; studentId?: string },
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
        const role: "member" | "admin" | "super_admin" =
          userData.role === "super_admin" || userData.role === "admin"
            ? userData.role
            : isBootstrappedSuperAdminIdentity(currentUser.email, currentUser.emailVerified)
              ? "super_admin"
              : "member";
        return {
          memberId,
          role,
          status: userData.status === "suspended" ? "suspended" : "active",
          fullName: normalizeDisplayName(
            typeof userData.fullName === "string" ? userData.fullName : currentUser.displayName,
            currentUser.email,
          ),
          preferences: (userData.preferences as Record<string, unknown> | undefined) ?? DEFAULT_USER_PREFERENCES,
        };
      }
      if (response.status !== 503) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new MemberAccountGateError(
          "incomplete_profile",
          body?.message || "Không thể kích hoạt tài khoản thành viên qua máy chủ.",
        );
      }
    }

    return runOnboardingRepairTransaction(db, currentUser, extra);
  })().finally(() => {
    if (inFlightOnboarding.get(uid) === task) {
      inFlightOnboarding.delete(uid);
    }
  });

  inFlightOnboarding.set(uid, task);
  return task;
}

async function runOnboardingRepairTransaction(
  db: Firestore,
  currentUser: User,
  extra: { fullName?: string; username?: string; studentId?: string } | undefined,
): Promise<ClientOnboardingResult> {
  const uid = currentUser.uid;
  const email = (currentUser.email || "").trim().toLowerCase();
  const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(email, currentUser.emailVerified);

  const userRef = doc(db, "users", uid);
  const privateRef = doc(db, "privateUsers", uid);
  const pendingRef = doc(db, "pendingRegistrations", uid);

  let postTxPublicRepair: { memberId: string; fullName: string } | null = null;
  const txResult = await runTransaction(db, async (transaction) => {
    postTxPublicRepair = null;
    const [userSnap, privateSnap, pendingSnap] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
      transaction.get(pendingRef),
    ]);

    const existingUser = userSnap.exists() ? userSnap.data() : null;
    if (existingUser?.status === "suspended") {
      throw new Error("Tài khoản STP đang bị tạm khóa. Vui lòng liên hệ quản trị viên.");
    }

    const existingPrivate = privateSnap.exists() ? privateSnap.data() : null;
    const privateComplete = isCompletePrivateUserRecord(existingPrivate);
    const wasAlreadyVerifiedBeforeTx = Boolean(
      existingUser
      && existingUser.status === "active"
      && (privateComplete || isBootstrappedSuper),
    );

    const rawExistingMemberId =
      typeof existingUser?.memberId === "string" && /^[0-9]{6}$/.test(existingUser.memberId) && existingUser.memberId !== "000000"
        ? existingUser.memberId
        : null;
    const hasAnyStoredMemberId = Boolean(
      existingUser && typeof existingUser.memberId === "string" && existingUser.memberId.length > 0,
    );

    const existingPublicSnap = rawExistingMemberId
      ? await transaction.get(doc(db, "publicProfiles", rawExistingMemberId))
      : null;

    // Only reuse existingMemberId if publicProfiles/{id} is absent or belongs to this uid.
    const existingMemberId =
      rawExistingMemberId && (!existingPublicSnap?.exists() || existingPublicSnap.data()?.uid === uid)
        ? rawExistingMemberId
        : null;

    const existingRawFullName = typeof existingUser?.fullName === "string" ? existingUser.fullName : "";
    const hasValidStoredFullName =
      existingRawFullName.length >= 1
      && existingRawFullName.length <= 60
      && existingRawFullName.trim() === existingRawFullName;
    const existingPublicVerified = existingPublicSnap?.exists()
      ? existingPublicSnap.data()?.emailVerified === true
      : false;

    if (
      existingUser
      && existingUser.status === "active"
      && existingMemberId
      && existingPublicSnap?.exists()
      && existingPublicVerified
      && privateComplete
      && hasValidStoredFullName
      && typeof existingUser.bio === "string"
      && existingUser.preferences
      && typeof existingUser.preferences === "object"
    ) {
      const existingRole =
        existingUser.role === "super_admin" || existingUser.role === "admin"
          ? existingUser.role
          : isBootstrappedSuper
            ? "super_admin"
            : "member";
      return {
        memberId: existingMemberId,
        role: existingRole,
        status: "active" as const,
        fullName: existingRawFullName,
        preferences: existingUser.preferences as Record<string, unknown>,
      };
    }

    const pendingData = pendingSnap.exists() ? pendingSnap.data() : null;
    if (!existingUser && !pendingData && !isBootstrappedSuper && !extra) {
      throw new MemberAccountGateError(
        "incomplete_profile",
        "Tài khoản này chưa có hồ sơ thành viên STP. Vui lòng đăng ký bằng biểu mẫu trước khi đăng nhập.",
      );
    }

    const rawFullName =
      extra?.fullName ||
      (typeof pendingData?.fullName === "string" ? pendingData.fullName : undefined) ||
      (typeof existingUser?.fullName === "string" ? existingUser.fullName : undefined) ||
      currentUser.displayName;
    const normalizedFullName = normalizeDisplayName(rawFullName, email);
    const canonicalFullName = existingUser && hasValidStoredFullName ? existingRawFullName : normalizedFullName;

    const rawUsername =
      extra?.username ||
      (typeof pendingData?.username === "string" ? pendingData.username : undefined) ||
      (typeof existingUser?.username === "string" ? existingUser.username : undefined);
    const username =
      rawUsername && /^[a-z0-9_.]{3,20}$/.test(rawUsername)
        ? rawUsername
        : deriveFallbackUsername(email, uid);

    // Preserve existing privateUsers.studentId verbatim so security rule immutability holds on update.
    const existingVerbatimStudentId =
      typeof existingPrivate?.studentId === "string"
      && existingPrivate.studentId.length >= 5
      && existingPrivate.studentId.length <= 20
        ? existingPrivate.studentId
        : undefined;
    const rawStudentId =
      extra?.studentId ||
      (typeof pendingData?.studentId === "string" ? pendingData.studentId : undefined);
    const hasExplicitStudentId = Boolean(rawStudentId && rawStudentId.trim().length >= 5 && rawStudentId.trim().length <= 20);
    const studentId = existingVerbatimStudentId
      ?? (hasExplicitStudentId ? rawStudentId!.trim().toUpperCase() : deriveFallbackStudentId(uid));

    // Probe unused 6-digit publicProfiles slots before writes when no memberId is assigned yet.
    let assignedMemberId = existingMemberId;
    let resolvedPublicSnap = existingPublicSnap;
    if (!assignedMemberId) {
      for (const candidateId of deriveCandidateMemberIds(uid, 8)) {
        const candidateSnap = await transaction.get(doc(db, "publicProfiles", candidateId));
        if (!candidateSnap.exists() || candidateSnap.data()?.uid === uid) {
          assignedMemberId = candidateId;
          resolvedPublicSnap = candidateSnap;
          break;
        }
      }
    }
    if (!assignedMemberId) {
      throw new MemberAccountGateError(
        "incomplete_profile",
        "Không thể cấp mã thành viên mới lúc này. Vui lòng thử lại sau giây lát.",
      );
    }

    const role: "member" | "admin" | "super_admin" =
      existingUser?.role === "super_admin" || existingUser?.role === "admin"
        ? existingUser.role
        : isBootstrappedSuper
          ? "super_admin"
          : "member";

    const nextVerificationStatus = resolveSyncedVerificationStatus({
      studentId,
      currentStatus: existingPrivate?.verificationStatus,
    });

    if (!privateSnap.exists() || !privateComplete) {
      const preservedEmail =
        typeof existingPrivate?.email === "string"
        && existingPrivate.email.length >= 3
        && existingPrivate.email.length <= 254
          ? existingPrivate.email
          : (email || `${uid}@users.stp.local`);
      transaction.set(privateRef, {
        email: preservedEmail,
        studentId,
        accountType:
          typeof existingPrivate?.accountType === "string" && existingPrivate.accountType.trim()
            ? existingPrivate.accountType
            : currentUser.providerData.some((item) => item.providerId === "password")
              ? "email_password"
              : "google",
        verificationStatus:
          nextVerificationStatus === "student_verified" ? "pending_review" : nextVerificationStatus,
        termsVersion:
          typeof existingPrivate?.termsVersion === "string" && existingPrivate.termsVersion.trim()
            ? existingPrivate.termsVersion
            : TERMS_VERSION,
        termsAcceptedAt: serverTimestamp(),
        emailVerifiedAt: serverTimestamp(),
      });
    }

    if (!resolvedPublicSnap?.exists()) {
      transaction.set(doc(db, "publicProfiles", assignedMemberId), {
        memberId: assignedMemberId,
        uid,
        fullName: canonicalFullName,
        username,
        bio: typeof existingUser?.bio === "string" ? existingUser.bio.slice(0, 500) : "",
        profileVisibility: existingUser?.profileVisibility === "private" ? "private" : "members",
        role,
        emailVerified: true,
        studentVerified: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (resolvedPublicSnap.data()?.uid === uid) {
      const publicData = resolvedPublicSnap.data();
      const needsPublicEmailRepair = publicData?.emailVerified !== true;
      const needsPublicNameRepair = !hasValidStoredFullName && publicData?.fullName !== canonicalFullName;
      if (needsPublicEmailRepair || needsPublicNameRepair) {
        if (wasAlreadyVerifiedBeforeTx) {
          transaction.update(doc(db, "publicProfiles", assignedMemberId), {
            emailVerified: true,
            fullName: canonicalFullName,
            updatedAt: serverTimestamp(),
          });
        } else {
          postTxPublicRepair = { memberId: assignedMemberId, fullName: canonicalFullName };
        }
      }
    }

    if (!existingUser) {
      transaction.set(userRef, {
        memberId: assignedMemberId,
        fullName: canonicalFullName,
        username,
        studentIdMasked: maskStudentId(studentId),
        role,
        status: "active",
        studentVerified: false,
        bio: "",
        receivedLikesCount: 0,
        profileVisibility: "members",
        preferences: DEFAULT_USER_PREFERENCES,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        emailVerifiedAt: serverTimestamp(),
      });
    } else {
      const userPatch: Record<string, unknown> = {};
      if (!existingMemberId && !hasAnyStoredMemberId) {
        userPatch.memberId = assignedMemberId;
      }
      if (existingUser.status === "pending_email") {
        userPatch.status = "active";
        userPatch.emailVerifiedAt = serverTimestamp();
      }
      if (!existingUser.preferences || typeof existingUser.preferences !== "object") {
        userPatch.preferences = DEFAULT_USER_PREFERENCES;
      }
      if (Object.keys(userPatch).length > 0) {
        userPatch.updatedAt = serverTimestamp();
        transaction.update(userRef, userPatch);
      }
    }

    if (pendingSnap.exists()) {
      transaction.delete(pendingRef);
    }

    return {
      memberId: assignedMemberId,
      role,
      status: "active" as const,
      fullName: canonicalFullName,
      preferences: (existingUser?.preferences as Record<string, unknown> | undefined) ?? DEFAULT_USER_PREFERENCES,
    };
  });

  if (postTxPublicRepair) {
    const repair = postTxPublicRepair as { memberId: string; fullName: string };
    await updateDoc(doc(db, "publicProfiles", repair.memberId), {
      emailVerified: true,
      fullName: repair.fullName,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  }

  return txResult;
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
