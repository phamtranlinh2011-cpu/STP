import type { User } from "firebase/auth";
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  updateDoc,
  type DocumentSnapshot,
  type Firestore,
} from "firebase/firestore";
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  DEFAULT_USER_PREFERENCES,
  TERMS_VERSION,
  deriveFallbackStudentId,
  deriveFallbackUsername,
  formatMemberId,
  getFirebaseErrorCode,
  hashClientStudentIdClaim,
  hashClientUsernameClaim,
  isBootstrappedSuperAdminIdentity,
  isPermissionDeniedError,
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

class OnboardingCandidateExhaustedError extends Error {
  readonly nextCandidateCount: number;

  constructor(nextCandidateCount: number) {
    super("Onboarding candidate member IDs exhausted within transaction window.");
    this.nextCandidateCount = nextCandidateCount;
  }
}

const ZERO_SHA256_CLAIM_ID = "0".repeat(64);
const clientClaimSupportCache = new WeakMap<Firestore, boolean>();
const clientClaimProbeInFlight = new WeakMap<Firestore, Promise<boolean>>();
const warnedMissingClaimRules = new WeakSet<Firestore>();

async function supportsClientClaimCollections(db: Firestore): Promise<boolean> {
  const cached = clientClaimSupportCache.get(db);
  if (typeof cached === "boolean") {
    return cached;
  }
  const inFlight = clientClaimProbeInFlight.get(db);
  if (inFlight) {
    return inFlight;
  }

  const probe = (async (): Promise<boolean> => {
    try {
      await getDoc(doc(db, "clientUsernameClaims", ZERO_SHA256_CLAIM_ID));
      await getDoc(doc(db, "clientStudentIdClaims", ZERO_SHA256_CLAIM_ID));
      clientClaimSupportCache.set(db, true);
      return true;
    } catch (caught) {
      if (isPermissionDeniedError(caught)) {
        clientClaimSupportCache.set(db, false);
        if (!warnedMissingClaimRules.has(db)) {
          warnedMissingClaimRules.add(db);
          console.warn(
            "[STP] Firestore claim-lock rules (clientUsernameClaims/clientStudentIdClaims) are not active on the database yet; skipping client claim enforcement until firestore.rules is deployed.",
          );
        }
        return false;
      }
      return false;
    } finally {
      clientClaimProbeInFlight.delete(db);
    }
  })();

  clientClaimProbeInFlight.set(db, probe);
  return probe;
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
  } catch (caught) {
    if (isPermissionDeniedError(caught)) {
      return false;
    }
    throw caught;
  }
}

async function resolveAvailableClientUsername(
  db: Firestore,
  baseUsername: string,
  uid: string,
  supportsClaims: boolean,
): Promise<string> {
  if (!supportsClaims) {
    return baseUsername;
  }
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
  const supportsClaims = await supportsClientClaimCollections(db);
  const usernameClaimId = await hashClientUsernameClaim(params.username);
  const studentIdClaimId = await hashClientStudentIdClaim(params.studentId);
  const usernameClaimRef = doc(db, "clientUsernameClaims", usernameClaimId);
  const studentIdClaimRef = doc(db, "clientStudentIdClaims", studentIdClaimId);
  const pendingRef = doc(db, "pendingRegistrations", uid);

  if (supportsClaims) {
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
  }

  await runTransaction(db, async (transaction) => {
    const pendingSnap = await transaction.get(pendingRef);
    let usernameSnap: DocumentSnapshot | null = null;
    let studentIdSnap: DocumentSnapshot | null = null;

    if (supportsClaims) {
      try {
        usernameSnap = await transaction.get(usernameClaimRef);
      } catch (caught) {
        if (isPermissionDeniedError(caught)) {
          throw new ClientClaimConflictError(
            "username",
            params.isEn ? "This username is already taken." : "Username này đã được sử dụng.",
          );
        }
        throw caught;
      }
      if (usernameSnap.exists() && usernameSnap.data()?.uid !== uid) {
        throw new ClientClaimConflictError(
          "username",
          params.isEn ? "This username is already taken." : "Username này đã được sử dụng.",
        );
      }

      try {
        studentIdSnap = await transaction.get(studentIdClaimRef);
      } catch (caught) {
        if (isPermissionDeniedError(caught)) {
          throw new ClientClaimConflictError(
            "studentId",
            params.isEn ? "This student ID is already registered." : "Mã sinh viên này đã được sử dụng.",
          );
        }
        throw caught;
      }
      if (studentIdSnap.exists() && studentIdSnap.data()?.uid !== uid) {
        throw new ClientClaimConflictError(
          "studentId",
          params.isEn ? "This student ID is already registered." : "Mã sinh viên này đã được sử dụng.",
        );
      }
    }

    if (supportsClaims && usernameSnap && !usernameSnap.exists()) {
      transaction.set(usernameClaimRef, { uid, createdAt: serverTimestamp() });
    }
    if (supportsClaims && studentIdSnap && !studentIdSnap.exists()) {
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
  for (let attempt = 0; attempt < 200; attempt += 1) {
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

    return runOnboardingTransaction(db, currentUser, extra, 1, 3);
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
  retriesLeft = 3,
): Promise<ClientOnboardingResult> {
  const uid = currentUser.uid;
  const email = (currentUser.email || "").trim().toLowerCase();
  const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(email, currentUser.emailVerified);

  const userRef = doc(db, "users", uid);
  const privateRef = doc(db, "privateUsers", uid);
  const pendingRef = doc(db, "pendingRegistrations", uid);
  const counterRef = doc(db, "counters", "memberId");
  const supportsClaims = await supportsClientClaimCollections(db);

  try {
    let postTxPublicRepair: { memberId: string; fullName: string } | null = null;
    const txResult = await runTransaction(db, async (transaction) => {
      postTxPublicRepair = null;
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

      let existingPublicSnap = rawExistingMemberId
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
      const hasExplicitUsername = Boolean(rawUsername && /^[a-z0-9_.]{3,20}$/.test(rawUsername));
      const baseUsername = hasExplicitUsername
        ? rawUsername!
        : deriveFallbackUsername(email, uid);
      const username = existingUser
        ? baseUsername
        : hasExplicitUsername
          ? baseUsername
          : await resolveAvailableClientUsername(db, baseUsername, uid, supportsClaims);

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

      const [usernameClaimId, studentIdClaimId] = supportsClaims
        ? await Promise.all([
            hashClientUsernameClaim(username),
            hashClientStudentIdClaim(studentId),
          ])
        : ["", ""];
      const usernameClaimRef = supportsClaims ? doc(db, "clientUsernameClaims", usernameClaimId) : null;
      const studentIdClaimRef = supportsClaims ? doc(db, "clientStudentIdClaims", studentIdClaimId) : null;

      let usernameClaimSnap: DocumentSnapshot | null = null;
      let studentIdClaimSnap: DocumentSnapshot | null = null;

      if (supportsClaims && usernameClaimRef && !existingUser) {
        try {
          usernameClaimSnap = await transaction.get(usernameClaimRef);
        } catch (caught) {
          if (isPermissionDeniedError(caught)) {
            throw new ClientClaimConflictError("username", "Username này đã được sử dụng cho một tài khoản khác.");
          }
          throw caught;
        }
        if (usernameClaimSnap.exists() && usernameClaimSnap.data()?.uid !== uid) {
          throw new ClientClaimConflictError("username", "Username này đã được sử dụng cho một tài khoản khác.");
        }
      }

      if (supportsClaims && studentIdClaimRef && !privateSnap.exists()) {
        try {
          studentIdClaimSnap = await transaction.get(studentIdClaimRef);
        } catch (caught) {
          if (isPermissionDeniedError(caught)) {
            throw new ClientClaimConflictError("studentId", "Mã sinh viên này đã được sử dụng cho một tài khoản khác.");
          }
          throw caught;
        }
        if (studentIdClaimSnap.exists() && studentIdClaimSnap.data()?.uid !== uid) {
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
          throw new OnboardingCandidateExhaustedError(candidateCount);
        }
      }

      const role: "member" | "admin" | "super_admin" =
        existingUser?.role === "super_admin" || existingUser?.role === "admin"
          ? existingUser.role
          : isBootstrappedSuper
            ? "super_admin"
            : "member";

      if (!existingMemberId && !hasAnyStoredMemberId) {
        transaction.set(counterRef, {
          current: assignedCount,
          lastMemberId: assignedMemberId,
          updatedAt: serverTimestamp(),
        });
      }

      if (supportsClaims && usernameClaimRef && !existingUser && usernameClaimSnap && !usernameClaimSnap.exists()) {
        transaction.set(usernameClaimRef, {
          uid,
          createdAt: serverTimestamp(),
        });
      }

      if (supportsClaims && studentIdClaimRef && !privateSnap.exists() && studentIdClaimSnap && !studentIdClaimSnap.exists()) {
        transaction.set(studentIdClaimRef, {
          uid,
          createdAt: serverTimestamp(),
        });
      }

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
          fullName: canonicalFullName,
          username,
          bio: typeof existingUser?.bio === "string" ? existingUser.bio.slice(0, 500) : "",
          profileVisibility: existingUser?.profileVisibility === "private" ? "private" : "members",
          role,
          emailVerified: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (existingPublicSnap.data()?.uid === uid) {
        const publicData = existingPublicSnap.data();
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
        if (!hasValidStoredFullName) {
          userPatch.fullName = canonicalFullName;
        }
        if (typeof existingUser.bio !== "string") {
          userPatch.bio = "";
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
  } catch (caught) {
    if (caught instanceof ClientClaimConflictError) {
      throw caught;
    }
    if (retriesLeft > 0 && caught instanceof OnboardingCandidateExhaustedError) {
      const nextStart = await findAvailableCandidateOffset(db, caught.nextCandidateCount, uid);
      return runOnboardingTransaction(db, currentUser, extra, nextStart, retriesLeft - 1);
    }
    const code = getFirebaseErrorCode(caught);
    if (retriesLeft > 0 && (code === "permission-denied" || isPermissionDeniedError(caught))) {
      const counterSnap = await getDoc(counterRef).catch(() => null);
      const currentCount = counterSnap?.exists() && typeof counterSnap.data()?.current === "number"
        ? counterSnap.data()!.current
        : 0;
      const baseStart = Math.max(minCandidateCount, currentCount + 1);
      const nextStart = await findAvailableCandidateOffset(db, baseStart, uid);
      if (nextStart > minCandidateCount) {
        return runOnboardingTransaction(db, currentUser, extra, nextStart, retriesLeft - 1);
      }
    }
    throw caught;
  }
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
): Promise<VerifiedMemberActor> {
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
  if (
    !userSnap.exists()
    || userData?.status !== "active"
    || !rawMemberId
    || !validStoredName
    || !publicVerifiedOk
    || (!privateOk && !hasAdminDoc && !isBootstrapped)
  ) {
    onboarded = await ensureClientMemberOnboarding(db, currentUser);
    userSnap = await getDoc(userRef);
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
  if (!finalMemberId) {
    throw new MemberAccountGateError(
      "incomplete_profile",
      isEn
        ? "Member ID is not assigned yet. Please reload the page."
        : "Tài khoản chưa được cấp mã thành viên. Vui lòng tải lại trang.",
    );
  }

  let finalAuthorName = typeof latestUserData.fullName === "string" ? latestUserData.fullName : "";
  if (finalAuthorName.length < 1 || finalAuthorName.length > 60) {
    const repairedName = normalizeDisplayName(finalAuthorName || currentUser.displayName, currentUser.email);
    await updateDoc(userRef, { fullName: repairedName, updatedAt: serverTimestamp() });
    await updateDoc(doc(db, "publicProfiles", finalMemberId), {
      fullName: repairedName,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
    finalAuthorName = repairedName;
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
