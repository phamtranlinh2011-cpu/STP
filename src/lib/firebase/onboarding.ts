import type { User } from "firebase/auth";
import {
  doc,
  getDoc,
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
  hashClientStudentIdClaim,
  hashClientUsernameClaim,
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
  hashClientStudentIdClaim,
  hashClientUsernameClaim,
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

const inFlightOnboarding = new Map<string, Promise<ClientOnboardingResult>>();

export class ClientClaimConflictError extends Error {
  readonly field: "username" | "studentId";

  constructor(field: "username" | "studentId", message: string) {
    super(message);
    this.name = "ClientClaimConflictError";
    this.field = field;
  }
}

async function isClaimAvailableForUid(
  db: Firestore,
  collectionName: "clientUsernameClaims" | "clientStudentIdClaims",
  claimId: string,
  uid: string,
): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, collectionName, claimId));
    return !snap.exists() || snap.data()?.uid === uid;
  } catch {
    return false;
  }
}

async function resolveAvailableClientUsername(
  db: Firestore,
  baseUsername: string,
  uid: string,
): Promise<string> {
  const cleanUid = uid.toLowerCase().replace(/[^a-z0-9]/g, "");
  const candidates = [baseUsername];
  for (let i = 0; i < 5; i += 1) {
    const suffix = i === 0 ? cleanUid.slice(0, 4) || "stp1" : `${cleanUid.slice(0, 3) || "st"}${i}`;
    const trimmedBase = baseUsername.slice(0, Math.max(3, 20 - suffix.length - 1));
    candidates.push(`${trimmedBase}_${suffix}`.slice(0, 20));
  }
  for (const candidate of candidates) {
    if (!/^[a-z0-9_.]{3,20}$/.test(candidate)) continue;
    const claimId = await hashClientUsernameClaim(candidate);
    if (await isClaimAvailableForUid(db, "clientUsernameClaims", claimId, uid)) {
      return candidate;
    }
  }
  return baseUsername;
}

export async function reserveClientRegistrationClaims(
  db: Firestore,
  uid: string,
  params: { fullName: string; username: string; studentId: string; isEn?: boolean },
): Promise<void> {
  const usernameClaimId = await hashClientUsernameClaim(params.username);
  const studentIdClaimId = await hashClientStudentIdClaim(params.studentId);
  const usernameClaimRef = doc(db, "clientUsernameClaims", usernameClaimId);
  const studentIdClaimRef = doc(db, "clientStudentIdClaims", studentIdClaimId);
  const pendingRef = doc(db, "pendingRegistrations", uid);

  const usernameAvailable = await isClaimAvailableForUid(db, "clientUsernameClaims", usernameClaimId, uid);
  if (!usernameAvailable) {
    throw new ClientClaimConflictError(
      "username",
      params.isEn ? "This username is already taken." : "Username này đã được sử dụng.",
    );
  }

  const studentIdAvailable = await isClaimAvailableForUid(db, "clientStudentIdClaims", studentIdClaimId, uid);
  if (!studentIdAvailable) {
    throw new ClientClaimConflictError(
      "studentId",
      params.isEn ? "This student ID is already registered." : "Mã sinh viên này đã được sử dụng.",
    );
  }

  await runTransaction(db, async (transaction) => {
    const [usernameSnap, studentIdSnap, pendingSnap] = await Promise.all([
      transaction.get(usernameClaimRef).catch(() => null),
      transaction.get(studentIdClaimRef).catch(() => null),
      transaction.get(pendingRef),
    ]);

    if (!usernameSnap || (usernameSnap.exists() && usernameSnap.data()?.uid !== uid)) {
      throw new ClientClaimConflictError(
        "username",
        params.isEn ? "This username is already taken." : "Username này đã được sử dụng.",
      );
    }
    if (!studentIdSnap || (studentIdSnap.exists() && studentIdSnap.data()?.uid !== uid)) {
      throw new ClientClaimConflictError(
        "studentId",
        params.isEn ? "This student ID is already registered." : "Mã sinh viên này đã được sử dụng.",
      );
    }

    if (!usernameSnap.exists()) {
      transaction.set(usernameClaimRef, { uid, createdAt: serverTimestamp() });
    }
    if (!studentIdSnap.exists()) {
      transaction.set(studentIdClaimRef, { uid, createdAt: serverTimestamp() });
    }
    if (!pendingSnap.exists()) {
      transaction.set(pendingRef, {
        fullName: params.fullName,
        username: params.username,
        studentId: params.studentId,
        studentIdMasked: maskStudentId(params.studentId),
        createdAt: serverTimestamp(),
      });
    }
  });
}

async function findAvailableCandidateOffset(
  db: Firestore,
  startCount: number,
  uid: string,
): Promise<number> {
  let candidateCount = Math.max(1, startCount);
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const candidateId = formatMemberId(candidateCount);
    try {
      const snap = await getDoc(doc(db, "publicProfiles", candidateId));
      if (!snap.exists() || snap.data()?.uid === uid) {
        return candidateCount;
      }
    } catch {
      // Occupied private profile belonging to another user: advance to next ID.
    }
    candidateCount += 1;
  }
  return candidateCount;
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

    return runOnboardingTransaction(db, currentUser, extra, 1);
  })().finally(() => {
    if (inFlightOnboarding.get(uid) === task) {
      inFlightOnboarding.delete(uid);
    }
  });

  inFlightOnboarding.set(uid, task);
  return task;
}

async function runOnboardingTransaction(
  db: Firestore,
  currentUser: User,
  extra: { fullName?: string; username?: string; studentId?: string } | undefined,
  minCandidateCount: number,
  allowPermissionRetry = true,
): Promise<ClientOnboardingResult> {
  const uid = currentUser.uid;
  const email = (currentUser.email || "").trim().toLowerCase();
  const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(email, currentUser.emailVerified);

  const userRef = doc(db, "users", uid);
  const privateRef = doc(db, "privateUsers", uid);
  const pendingRef = doc(db, "pendingRegistrations", uid);
  const counterRef = doc(db, "counters", "memberId");

  try {
    return await runTransaction(db, async (transaction) => {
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
    const hasExplicitUsername = Boolean(rawUsername && /^[a-z0-9_.]{3,20}$/.test(rawUsername));
    const baseUsername = hasExplicitUsername
      ? rawUsername!
      : deriveFallbackUsername(email, uid);
    const username = existingUser
      ? baseUsername
      : hasExplicitUsername
        ? baseUsername
        : await resolveAvailableClientUsername(db, baseUsername, uid);

    const existingStudentId =
      typeof existingPrivate?.studentId === "string" && existingPrivate.studentId.trim().length >= 5 && existingPrivate.studentId.trim().length <= 20
        ? existingPrivate.studentId.trim().toUpperCase()
        : undefined;
    const rawStudentId =
      existingStudentId ||
      extra?.studentId ||
      (typeof pendingData?.studentId === "string" ? pendingData.studentId : undefined);
    const hasExplicitStudentId = Boolean(rawStudentId && rawStudentId.trim().length >= 5 && rawStudentId.trim().length <= 20);
    const studentId = hasExplicitStudentId
      ? rawStudentId!.trim().toUpperCase()
      : deriveFallbackStudentId(uid);

    const [usernameClaimId, studentIdClaimId] = await Promise.all([
      hashClientUsernameClaim(username),
      hashClientStudentIdClaim(studentId),
    ]);
    const usernameClaimRef = doc(db, "clientUsernameClaims", usernameClaimId);
    const studentIdClaimRef = doc(db, "clientStudentIdClaims", studentIdClaimId);

    const [usernameClaimSnap, studentIdClaimSnap] = await Promise.all([
      !existingUser ? transaction.get(usernameClaimRef).catch(() => null) : Promise.resolve(null),
      !privateSnap.exists() ? transaction.get(studentIdClaimRef).catch(() => null) : Promise.resolve(null),
    ]);

    if (!existingUser) {
      if (!usernameClaimSnap || (usernameClaimSnap.exists() && usernameClaimSnap.data()?.uid !== uid)) {
        throw new ClientClaimConflictError("username", "Username này đã được sử dụng cho một tài khoản khác.");
      }
    }
    if (!privateSnap.exists()) {
      if (!studentIdClaimSnap || (studentIdClaimSnap.exists() && studentIdClaimSnap.data()?.uid !== uid)) {
        throw new ClientClaimConflictError("studentId", "Mã sinh viên này đã được sử dụng cho một tài khoản khác.");
      }
    }

    const currentCount = counterSnap.exists() && typeof counterSnap.data()?.current === "number"
      ? counterSnap.data()!.current
      : 0;

    let assignedCount = currentCount;
    let assignedMemberId = existingMemberId;

    if (!assignedMemberId) {
      let candidateCount = Math.max(minCandidateCount, currentCount + 1);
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
        assignedCount = Math.max(minCandidateCount, currentCount + 1);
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

    if (!existingUser && usernameClaimSnap && !usernameClaimSnap.exists()) {
      transaction.set(usernameClaimRef, {
        uid,
        createdAt: serverTimestamp(),
      });
    }

    if (!privateSnap.exists() && studentIdClaimSnap && !studentIdClaimSnap.exists()) {
      transaction.set(studentIdClaimRef, {
        uid,
        createdAt: serverTimestamp(),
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
  } catch (caught) {
    const code =
      typeof caught === "object" && caught && "code" in caught
        ? String((caught as { code?: unknown }).code)
        : "";
    if (allowPermissionRetry && (code === "permission-denied" || (caught instanceof Error && /permission/i.test(caught.message)))) {
      const counterSnap = await getDoc(counterRef).catch(() => null);
      const currentCount = counterSnap?.exists() && typeof counterSnap.data()?.current === "number"
        ? counterSnap.data()!.current
        : 0;
      const nextStart = await findAvailableCandidateOffset(db, Math.max(minCandidateCount, currentCount + 1), uid);
      if (nextStart > Math.max(minCandidateCount, currentCount + 1)) {
        return runOnboardingTransaction(db, currentUser, extra, nextStart, false);
      }
    }
    throw caught;
  }
}
