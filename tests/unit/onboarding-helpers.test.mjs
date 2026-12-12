import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_DAILY_LIMIT_FREE,
  BOOKMARK_LIMITS,
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  PREMIUM_MONTHLY_PRICE_VND,
  USER_RANK,
  VERIFICATION_STATUS,
  deriveCandidateMemberIds,
  deriveFallbackStudentId,
  deriveFallbackUsername,
  formatMemberId,
  getBookmarkLimitForRank,
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
  isCommunityVerifiedStatus,
  isFallbackStudentId,
  isOfficialStudentVerifiedStatus,
  isPremiumToolPricing,
  maskStudentId,
  normalizeDisplayName,
  normalizeUserRank,
  resolveAdminRole,
  resolveSyncedVerificationStatus,
} from "../../src/lib/firebase/onboarding-helpers.mjs";

test("bootstrapped super admin identity requires exact verified email", () => {
  assert.equal(isBootstrappedSuperAdminIdentity(BOOTSTRAPPED_SUPER_ADMIN_EMAIL, true), true);
  assert.equal(isBootstrappedSuperAdminIdentity(" DEFFQSQW@GMAIL.COM ", true), true);
  assert.equal(isBootstrappedSuperAdminIdentity("lyhoanggiabao2008@gmail.com", true), true);
  assert.equal(isBootstrappedSuperAdminIdentity("lyhoanggiabao2008@gmail.com", false), false);
  assert.equal(isBootstrappedSuperAdminIdentity(BOOTSTRAPPED_SUPER_ADMIN_EMAIL, false), false);
  assert.equal(isBootstrappedSuperAdminIdentity("other@gmail.com", true), false);
});

test("resolveAdminRole prioritizes verified claims, admin doc, and bootstrapped super admin", () => {
  assert.equal(
    resolveAdminRole({ tokenRole: "super_admin", email: "a@b.com", emailVerified: true }),
    "super_admin",
  );
  assert.equal(
    resolveAdminRole({ adminDocRole: "admin", email: "a@b.com", emailVerified: true }),
    "admin",
  );
  assert.equal(
    resolveAdminRole({ email: BOOTSTRAPPED_SUPER_ADMIN_EMAIL, emailVerified: true }),
    "super_admin",
  );
  assert.equal(
    resolveAdminRole({ email: BOOTSTRAPPED_SUPER_ADMIN_EMAIL, emailVerified: false }),
    null,
  );
  assert.equal(
    resolveAdminRole({
      tokenRole: "super_admin",
      email: BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
      emailVerified: true,
      mustChangePassword: true,
    }),
    null,
  );
});

test("member ID, student ID masking, and fallback identity helpers obey Firestore rules constraints", () => {
  assert.equal(formatMemberId(1), "000001");
  assert.equal(formatMemberId(42), "000042");
  const candidateIds = deriveCandidateMemberIds("uid-test-123456", 8);
  assert.equal(candidateIds.length, 8);
  assert.equal(new Set(candidateIds).size, 8);
  for (const id of candidateIds) {
    assert.match(id, /^[0-9]{6}$/);
    assert.notEqual(id, "000000");
    assert.ok(Number(id) >= 100_000);
  }
  assert.equal(maskStudentId("52200012"), "52****12");
  assert.equal(maskStudentId("1234"), "****");

  const usernameShort = deriveFallbackUsername("a@tdtu.edu.vn", "uid123456");
  assert.match(usernameShort, /^[a-z0-9_.]{3,20}$/);

  const usernameNormal = deriveFallbackUsername("Student.One+tag@gmail.com", "uid999");
  assert.match(usernameNormal, /^[a-z0-9_.]{3,20}$/);

  const studentFallback = deriveFallbackStudentId("abcDEF123456");
  assert.ok(studentFallback.startsWith("EXT-"));
  assert.ok(studentFallback.length >= 5 && studentFallback.length <= 20);
  assert.equal(isFallbackStudentId(studentFallback), true);
  assert.equal(isFallbackStudentId("52200012"), false);

  assert.equal(normalizeDisplayName("  Nguyen   Van   A  ", "a@b.com"), "Nguyen Van A");
  assert.equal(normalizeDisplayName("", "student@tdtu.edu.vn"), "student");
});

test("verification status helpers separate email verification from official student verification", () => {
  assert.equal(isCommunityVerifiedStatus(VERIFICATION_STATUS.EMAIL_VERIFIED), true);
  assert.equal(isCommunityVerifiedStatus(VERIFICATION_STATUS.PENDING_REVIEW), true);
  assert.equal(isCommunityVerifiedStatus(VERIFICATION_STATUS.STUDENT_VERIFIED), true);
  assert.equal(isCommunityVerifiedStatus("verified"), true);
  assert.equal(isCommunityVerifiedStatus("pending"), false);

  assert.equal(isOfficialStudentVerifiedStatus(VERIFICATION_STATUS.STUDENT_VERIFIED), true);
  assert.equal(isOfficialStudentVerifiedStatus(VERIFICATION_STATUS.PENDING_REVIEW), false);
  assert.equal(isOfficialStudentVerifiedStatus(VERIFICATION_STATUS.EMAIL_VERIFIED), false);
  assert.equal(isOfficialStudentVerifiedStatus("verified"), false);

  // Sync never self-grants student_verified and downgrades EXT- fallback IDs to email_verified
  assert.equal(
    resolveSyncedVerificationStatus({ studentId: "EXT-ABC123", currentStatus: "student_verified" }),
    VERIFICATION_STATUS.EMAIL_VERIFIED,
  );
  assert.equal(
    resolveSyncedVerificationStatus({ studentId: "52200012", currentStatus: "pending" }),
    VERIFICATION_STATUS.PENDING_REVIEW,
  );
  assert.equal(
    resolveSyncedVerificationStatus({ studentId: "52200012", currentStatus: "verified" }),
    VERIFICATION_STATUS.PENDING_REVIEW,
  );
  assert.equal(
    resolveSyncedVerificationStatus({ studentId: "52200012", currentStatus: "student_verified" }),
    VERIFICATION_STATUS.STUDENT_VERIFIED,
  );

  assert.equal(
    isActivePrivateUserData({ verificationStatus: "pending_review", termsAcceptedAt: new Date(), studentId: "52200012" }),
    true,
  );
  assert.equal(
    isActivePrivateUserData({ verificationStatus: "pending", termsAcceptedAt: new Date(), studentId: "52200012" }),
    false,
  );
});

test("rank helpers enforce Free vs Premium limits and tool pricing", () => {
  assert.equal(USER_RANK.FREE, "free");
  assert.equal(USER_RANK.PREMIUM, "premium");
  assert.equal(BOOKMARK_LIMITS.free, 8);
  assert.equal(BOOKMARK_LIMITS.premium, 30);
  assert.equal(AI_DAILY_LIMIT_FREE, 2);
  assert.equal(PREMIUM_MONTHLY_PRICE_VND, 20000);

  assert.equal(normalizeUserRank("premium"), "premium");
  assert.equal(normalizeUserRank(" PREMIUM "), "premium");
  assert.equal(normalizeUserRank("free"), "free");
  assert.equal(normalizeUserRank(undefined), "free");
  assert.equal(normalizeUserRank("vip"), "free");

  assert.equal(getBookmarkLimitForRank("free"), 8);
  assert.equal(getBookmarkLimitForRank(undefined), 8);
  assert.equal(getBookmarkLimitForRank("premium"), 30);

  assert.equal(isPremiumToolPricing("Premium"), true);
  assert.equal(isPremiumToolPricing(" premium "), true);
  assert.equal(isPremiumToolPricing("Miễn phí"), false);
  assert.equal(isPremiumToolPricing("Free"), false);
  assert.equal(isPremiumToolPricing(undefined), false);
});
