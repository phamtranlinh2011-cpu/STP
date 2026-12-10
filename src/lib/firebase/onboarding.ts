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

    const existingMemberId =
      typeof existingUser?.memberId === "string" && /^[0-9]{6}$/.test(existingUser.memberId) && existingUser.memberId !== "000000"
        ? existingUser.memberId
        : null;

    if (existingUser && existingMemberId && privateSnap.exists()) {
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

    const rawStudentId =
      extra?.studentId ||
      (typeof pendingData?.studentId === "string" ? pendingData.studentId : undefined);
    const studentId =
      rawStudentId && rawStudentId.trim().length >= 5 && rawStudentId.trim().length <= 20
        ? rawStudentId.trim().toUpperCase()
        : deriveFallbackStudentId(uid);

    const currentCount = counterSnap.exists() && typeof counterSnap.data()?.current === "number"
      ? counterSnap.data()!.current
      : 0;
    const assignedMemberId = existingMemberId || formatMemberId(currentCount + 1);
    const role: "member" | "admin" | "super_admin" =
      existingUser?.role === "super_admin" || existingUser?.role === "admin"
        ? existingUser.role
        : isBootstrappedSuper
          ? "super_admin"
          : "member";

    if (!existingMemberId) {
      transaction.set(counterRef, {
        current: currentCount + 1,
        lastMemberId: assignedMemberId,
        updatedAt: serverTimestamp(),
      });
    }

    if (!privateSnap.exists()) {
      transaction.set(privateRef, {
        email: email || `${uid}@users.stp.local`,
        studentId,
        accountType: currentUser.providerData.some((item) => item.providerId === "password") ? "email_password" : "google",
        verificationStatus: "verified",
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: serverTimestamp(),
        emailVerifiedAt: serverTimestamp(),
      });
    }

    if (!existingUser || !existingMemberId) {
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
    } else if (!existingMemberId) {
      transaction.update(userRef, {
        memberId: assignedMemberId,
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
