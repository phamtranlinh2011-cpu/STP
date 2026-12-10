import type { User } from "firebase/auth";
import {
  doc,
  runTransaction,
  serverTimestamp,
  type Firestore,
} from "firebase/firestore";
import {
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
} from "./onboarding-helpers.mjs";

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
  if (!data) return false;
  return (
    data.verificationStatus === "verified"
    && Boolean(data.termsAcceptedAt)
    && typeof data.studentId === "string"
    && data.studentId.trim().length >= 5
  );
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
  const email = (currentUser.email || "").trim().toLowerCase();
  const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(email, currentUser.emailVerified);

  const userRef = doc(db, "users", uid);
  const privateRef = doc(db, "privateUsers", uid);
  const pendingRef = doc(db, "pendingRegistrations", uid);
  const counterRef = doc(db, "counters", "memberId");

  return runTransaction(db, async (transaction) => {
    const [userSnap, privateSnap, pendingSnap, counterSnap] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
      transaction.get(pendingRef),
      transaction.get(counterRef),
    ]);

    const existingUser = userSnap.exists() ? userSnap.data() : null;
    if (existingUser?.status === "suspended") {
      throw new Error("Tài khoản STP đang bị tạm khóa. Vui lòng liên hệ quản trị viên.");
    }

    const existingPrivate = privateSnap.exists() ? privateSnap.data() : null;
    const privateComplete = isCompletePrivateUserRecord(existingPrivate);

    const rawExistingMemberId =
      typeof existingUser?.memberId === "string" && /^[0-9]{6}$/.test(existingUser.memberId) && existingUser.memberId !== "000000"
        ? existingUser.memberId
        : null;

    let existingPublicSnap = rawExistingMemberId
      ? await transaction.get(doc(db, "publicProfiles", rawExistingMemberId))
      : null;

    // Only reuse existingMemberId if publicProfiles/{id} is absent or belongs to this uid.
    const existingMemberId =
      rawExistingMemberId && (!existingPublicSnap?.exists() || existingPublicSnap.data()?.uid === uid)
        ? rawExistingMemberId
        : null;

    if (
      existingUser
      && existingUser.status === "active"
      && existingMemberId
      && existingPublicSnap?.exists()
      && privateComplete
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
        status: "active",
        fullName: normalizeDisplayName(existingUser.fullName as string | undefined, email),
        preferences: (existingUser.preferences as Record<string, unknown> | undefined) ?? DEFAULT_USER_PREFERENCES,
      };
    }

    const pendingData = pendingSnap.exists() ? pendingSnap.data() : null;
    const rawFullName =
      extra?.fullName ||
      (typeof pendingData?.fullName === "string" ? pendingData.fullName : undefined) ||
      (typeof existingUser?.fullName === "string" ? existingUser.fullName : undefined) ||
      currentUser.displayName;
    const fullName = normalizeDisplayName(rawFullName, email);

    const rawUsername =
      extra?.username ||
      (typeof pendingData?.username === "string" ? pendingData.username : undefined) ||
      (typeof existingUser?.username === "string" ? existingUser.username : undefined);
    const username =
      rawUsername && /^[a-z0-9_.]{3,20}$/.test(rawUsername)
        ? rawUsername
        : deriveFallbackUsername(email, uid);

    const existingStudentId =
      typeof existingPrivate?.studentId === "string" && existingPrivate.studentId.trim().length >= 5 && existingPrivate.studentId.trim().length <= 20
        ? existingPrivate.studentId.trim().toUpperCase()
        : undefined;
    const rawStudentId =
      existingStudentId ||
      extra?.studentId ||
      (typeof pendingData?.studentId === "string" ? pendingData.studentId : undefined);
    const studentId =
      rawStudentId && rawStudentId.trim().length >= 5 && rawStudentId.trim().length <= 20
        ? rawStudentId.trim().toUpperCase()
        : deriveFallbackStudentId(uid);

    const currentCount = counterSnap.exists() && typeof counterSnap.data()?.current === "number"
      ? counterSnap.data()!.current
      : 0;

    let assignedCount = currentCount;
    let assignedMemberId = existingMemberId;

    if (!assignedMemberId) {
      let candidateCount = Math.max(1, currentCount + 1);
      for (let attempt = 0; attempt < 25; attempt += 1) {
        const candidateId = formatMemberId(candidateCount);
        const candidateSnap = await transaction.get(doc(db, "publicProfiles", candidateId));
        if (!candidateSnap.exists() || candidateSnap.data()?.uid === uid) {
          assignedCount = candidateCount;
          assignedMemberId = candidateId;
          existingPublicSnap = candidateSnap;
          break;
        }
        candidateCount += 1;
      }
      if (!assignedMemberId) {
        assignedCount = Math.max(1, currentCount + 1);
        assignedMemberId = formatMemberId(assignedCount);
      }
    }

    const role: "member" | "admin" | "super_admin" =
      existingUser?.role === "super_admin" || existingUser?.role === "admin"
        ? existingUser.role
        : isBootstrappedSuper
          ? "super_admin"
          : "member";

    if (!existingMemberId) {
      transaction.set(counterRef, {
        current: assignedCount,
        lastMemberId: assignedMemberId,
        updatedAt: serverTimestamp(),
      });
    }

    if (!privateSnap.exists() || !privateComplete) {
      const preservedEmail =
        typeof existingPrivate?.email === "string" && existingPrivate.email.trim().length >= 3
          ? existingPrivate.email.trim()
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
        verificationStatus: "verified",
        termsVersion:
          typeof existingPrivate?.termsVersion === "string" && existingPrivate.termsVersion.trim()
            ? existingPrivate.termsVersion
            : TERMS_VERSION,
        termsAcceptedAt: serverTimestamp(),
        emailVerifiedAt: serverTimestamp(),
      });
    }

    if (!existingPublicSnap?.exists()) {
      transaction.set(doc(db, "publicProfiles", assignedMemberId), {
        memberId: assignedMemberId,
        uid,
        fullName,
        username,
        bio: typeof existingUser?.bio === "string" ? existingUser.bio.slice(0, 500) : "",
        profileVisibility: existingUser?.profileVisibility === "private" ? "private" : "members",
        role,
        emailVerified: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (!existingUser) {
      transaction.set(userRef, {
        memberId: assignedMemberId,
        fullName,
        username,
        studentIdMasked: maskStudentId(studentId),
        role,
        status: "active",
        bio: "",
        receivedLikesCount: 0,
        profileVisibility: "members",
        preferences: DEFAULT_USER_PREFERENCES,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        emailVerifiedAt: serverTimestamp(),
      });
    } else if (!existingMemberId || existingUser.status === "pending_email") {
      transaction.update(userRef, {
        ...(existingMemberId ? {} : { memberId: assignedMemberId }),
        ...(existingUser.status === "pending_email"
          ? { status: "active", emailVerifiedAt: serverTimestamp() }
          : {}),
        updatedAt: serverTimestamp(),
      });
    }

    if (pendingSnap.exists()) {
      transaction.delete(pendingRef);
    }

    return {
      memberId: assignedMemberId,
      role,
      status: "active",
      fullName,
      preferences: (existingUser?.preferences as Record<string, unknown> | undefined) ?? DEFAULT_USER_PREFERENCES,
    };
  });
}
