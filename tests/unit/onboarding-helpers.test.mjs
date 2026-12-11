import test from "node:test";
import assert from "node:assert/strict";
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  deriveFallbackStudentId,
  deriveFallbackUsername,
  formatMemberId,
  hashClientStudentIdClaim,
  hashClientUsernameClaim,
  isBootstrappedSuperAdminIdentity,
  maskStudentId,
  normalizeDisplayName,
  resolveAdminRole,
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
  assert.equal(maskStudentId("52200012"), "52****12");
  assert.equal(maskStudentId("1234"), "****");

  const usernameShort = deriveFallbackUsername("a@tdtu.edu.vn", "uid123456");
  assert.match(usernameShort, /^[a-z0-9_.]{3,20}$/);

  const usernameNormal = deriveFallbackUsername("Student.One+tag@gmail.com", "uid999");
  assert.match(usernameNormal, /^[a-z0-9_.]{3,20}$/);

  const studentFallback = deriveFallbackStudentId("abcDEF123456");
  assert.ok(studentFallback.startsWith("EXT-"));
  assert.ok(studentFallback.length >= 5 && studentFallback.length <= 20);

  assert.equal(normalizeDisplayName("  Nguyen   Van   A  ", "a@b.com"), "Nguyen Van A");
  assert.equal(normalizeDisplayName("", "student@tdtu.edu.vn"), "student");
});

test("client claim hashes produce normalized domain-separated 64-char SHA-256 hex IDs", async () => {
  const userHash1 = await hashClientUsernameClaim("  Student_01 ");
  const userHash2 = await hashClientUsernameClaim("student_01");
  const studentHash1 = await hashClientStudentIdClaim(" 522h0001 ");
  const studentHash2 = await hashClientStudentIdClaim("522H0001");

  assert.equal(userHash1, userHash2);
  assert.equal(studentHash1, studentHash2);
  assert.match(userHash1, /^[a-f0-9]{64}$/);
  assert.match(studentHash1, /^[a-f0-9]{64}$/);
  assert.notEqual(
    await hashClientUsernameClaim("522h0001"),
    await hashClientStudentIdClaim("522h0001"),
  );
});
