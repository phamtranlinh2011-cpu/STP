import test from "node:test";
import assert from "node:assert/strict";
import { validateImageBuffer } from "../../scripts/lib/media-validation.mjs";
import { decryptBackup, encryptBackup, parseBackupKey } from "../../scripts/lib/backup-crypto.mjs";
import { buildSearchTokens, normalizeSearchText, querySearchTerms } from "../../src/lib/search-index.mjs";
import { validateStorageBackupPayload, validateStorageObjectName } from "../../scripts/lib/storage-backup.mjs";

const key = Buffer.alloc(32, 7).toString("base64");

test("backup key parser accepts only a 32-byte base64 or 64-char hex key", () => {
  assert.equal(parseBackupKey(key).length, 32);
  assert.equal(parseBackupKey("ab".repeat(32)).length, 32);
  assert.throws(() => parseBackupKey("too-short"));
});

test("encrypted backup round-trips and rejects tampering or a wrong key", () => {
  const source = { format: "stp-firestore-backup-v2", documents: [{ id: "u1", value: 42 }] };
  const envelope = encryptBackup(source, key);
  assert.deepEqual(decryptBackup(envelope, key), source);
  assert.throws(() => decryptBackup(envelope, Buffer.alloc(32, 8).toString("base64")));
  const altered = { ...envelope, ciphertext: Buffer.from("tampered").toString("base64") };
  assert.throws(() => decryptBackup(altered, key));
});

test("image validation rejects MIME/signature mismatch and unsupported types", () => {
  const validPngHeader = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0,0x49,0x48,0x44,0x52]);
  const png = validateImageBuffer(validPngHeader, "image/png");
  assert.equal(png.valid, false); // truncated, despite a correct signature
  const validPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmN8AAAAASUVORK5CYII=", "base64");
  assert.equal(validateImageBuffer(validPng, "image/png").valid, true);
  assert.equal(validateImageBuffer(Buffer.from("not an image"), "image/png").valid, false);
  assert.equal(validateImageBuffer(Buffer.from("not an image"), "image/svg+xml").valid, false);
});

test("search normalization ignores Vietnamese accents and token query is bounded", () => {
  assert.equal(normalizeSearchText("Điểm Rèn Luyện"), "diem ren luyen");
  const tokens = buildSearchTokens("Điểm Rèn Luyện", "Tài liệu lập trình");
  assert.ok(tokens.includes("diem"));
  assert.ok(tokens.includes("lap"));
  assert.deepEqual(querySearchTerms("Điểm Rèn Luyện"), ["diem", "ren", "luyen"]);
  assert.ok(querySearchTerms("a b c d e f g h i j k").length <= 10);
});


test("Storage backup validation rejects traversal, duplicate objects and incorrect sizes", () => {
  assert.equal(validateStorageObjectName("avatars/user_1/avatar.webp"), true);
  assert.equal(validateStorageObjectName("avatars/../private/key"), false);
  const payload = {
    format: "stp-storage-backup-v1", projectId: "demo", bucketName: "demo.appspot.com",
    objectCount: 1, totalBytes: 3,
    objects: [{ name: "avatars/u/a.webp", size: 3, data: Buffer.from("abc").toString("base64"), metadata: { contentType: "image/webp" } }],
  };
  assert.deepEqual(validateStorageBackupPayload(payload, { projectId: "demo", bucketName: "demo.appspot.com" }), { objects: 1, totalBytes: 3 });
  assert.throws(() => validateStorageBackupPayload({ ...payload, objects: [{ ...payload.objects[0], name: "../secret" }] }));
  assert.throws(() => validateStorageBackupPayload({ ...payload, objects: [{ ...payload.objects[0], size: 99 }] }));
  assert.throws(() => validateStorageBackupPayload({ ...payload, objects: [payload.objects[0], payload.objects[0]], objectCount: 2, totalBytes: 6 }));
});

test("account-deletion worker cannot be triggered by the default npm script", async () => {
  const fs = await import("node:fs");
  const packageJson = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.doesNotMatch(packageJson.scripts["process:account-deletions"], /--confirm/);
  const worker = fs.readFileSync(new URL("../../scripts/process-account-deletions.mjs", import.meta.url), "utf8");
  const confirmationGuard = worker.indexOf('if (process.env.CONFIRM_ACCOUNT_DELETIONS !== "YES" && !process.argv.includes("--confirm"))');
  const firebaseInitialization = worker.indexOf("initializeApp(");
  assert.ok(confirmationGuard >= 0);
  assert.ok(firebaseInitialization > confirmationGuard, "explicit irreversible confirmation must be checked before Firebase initialization");
});


test("Firebase CLI deploy targets the same named Firestore database used by the app", async () => {
  const fs = await import("node:fs");
  const firebaseConfig = JSON.parse(fs.readFileSync(new URL("../../firebase.json", import.meta.url), "utf8"));
  const appletConfig = JSON.parse(fs.readFileSync(new URL("../../firebase-applet-config.json", import.meta.url), "utf8"));
  const configured = Array.isArray(firebaseConfig.firestore) ? firebaseConfig.firestore : [firebaseConfig.firestore];
  assert.ok(configured.some(entry => entry?.database === appletConfig.firestoreDatabaseId), "firebase.json must target the application's Firestore database for Rules and indexes");
});

test("firestore.rules guards optional JWT claim lookups before reading claim properties", async () => {
  const fs = await import("node:fs");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /function hasNoPendingPasswordChange\(\)\s*\{\s*return !\('mustChangePassword' in request\.auth\.token\)\s*\|\|\s*request\.auth\.token\.mustChangePassword != true;\s*\}/);
  assert.match(rules, /'email_verified' in request\.auth\.token/);
  assert.match(rules, /'email' in request\.auth\.token/);
  const mustChangeOccurrences = rules.match(/request\.auth\.token\.mustChangePassword/g) ?? [];
  assert.equal(mustChangeOccurrences.length, 1, "mustChangePassword must only be accessed inside hasNoPendingPasswordChange()");
  assert.match(rules, /match \/clientUsernameClaims\/\{claimId\}/);
  assert.match(rules, /match \/clientStudentIdClaims\/\{claimId\}/);
  assert.match(rules, /isValidSha256ClaimId\(claimId\)/);
});

test("storage.rules guards optional JWT claims and path traversal file names", async () => {
  const fs = await import("node:fs");
  const storageRules = fs.readFileSync(new URL("../../storage.rules", import.meta.url), "utf8");
  assert.match(storageRules, /'email_verified' in request\.auth\.token/);
  assert.match(storageRules, /!\('mustChangePassword' in request\.auth\.token\)/);
  assert.match(storageRules, /isValidUid\(uid\)/);
  assert.match(storageRules, /!fileName\.matches\('\.\*\\\\\.\\\\\.\.\*'\)/);
});

test("firestore.rules validates TDTU 6-category DRL scores (max 20 each, total capped at 100)", async () => {
  const fs = await import("node:fs");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  for (const field of ["studyScore", "disciplineScore", "activityScore", "citizenScore", "leadershipScore", "bonusScore"]) {
    assert.match(rules, new RegExp(`isValidDrlScore\\(data\\.${field}, 20\\)`));
  }
  assert.match(rules, /function isValidDrlTotal\(score, rawSum\)/);
  assert.match(rules, /rawSum > 100 && score == 100/);
});

test("onboarding permission error classification only flags permission-denied errors", async () => {
  const { getFirebaseErrorCode, isPermissionDeniedError } = await import("../../src/lib/firebase/onboarding-helpers.mjs");
  assert.equal(getFirebaseErrorCode({ code: "permission-denied" }), "permission-denied");
  assert.equal(isPermissionDeniedError({ code: "permission-denied" }), true);
  assert.equal(isPermissionDeniedError({ code: "firestore/permission-denied" }), true);
  assert.equal(isPermissionDeniedError(new Error("Missing or insufficient permissions.")), true);
  assert.equal(isPermissionDeniedError({ code: "unavailable" }), false);
  assert.equal(isPermissionDeniedError(new Error("Failed to get document because the client is offline.")), false);
});

test("anti-DDoS rate limiter enforces route tiers, progressive penalties, and bounded memory", async () => {
  const {
    classifyApiPolicy,
    createSlidingRateLimiter,
    extractClientIpFromHeaders,
    isAllowedApiMethod,
  } = await import("../../src/lib/security/rate-limit-core.mjs");

  assert.equal(
    extractClientIpFromHeaders({ "x-forwarded-for": "203.0.113.10, 10.0.0.1", "user-agent": "Mozilla" }),
    "203.0.113.10",
  );
  assert.equal(
    extractClientIpFromHeaders({ "cf-connecting-ip": "2001:DB8::1", "x-forwarded-for": "1.2.3.4" }),
    "2001:db8::1",
  );
  assert.match(extractClientIpFromHeaders({ "user-agent": "Bot/1.0" }), /^ua:[0-9a-f]{8}$/);

  assert.equal(isAllowedApiMethod("POST"), true);
  assert.equal(isAllowedApiMethod("TRACE"), false);
  assert.equal(classifyApiPolicy("/api/auth/username-login", "POST").bucket, "auth");
  assert.equal(classifyApiPolicy("/api/chat", "POST").bucket, "ai");
  assert.equal(classifyApiPolicy("/api/public-stats", "GET").bucket, "public-read");

  const limiter = createSlidingRateLimiter({ maxEntries: 100 });
  const strictPolicy = {
    bucket: "test",
    limit: 2,
    windowMs: 10_000,
    penaltyThreshold: 2,
    penaltyMs: 60_000,
    maxBodyBytes: 1024,
  };

  assert.equal(limiter.consume("ip1", strictPolicy, 1000).allowed, true);
  assert.equal(limiter.consume("ip1", strictPolicy, 2000).allowed, true);
  const third = limiter.consume("ip1", strictPolicy, 3000);
  assert.equal(third.allowed, false);
  assert.equal(third.penalized, false);

  const fourth = limiter.consume("ip1", strictPolicy, 4000);
  assert.equal(fourth.allowed, false);
  assert.equal(fourth.penalized, true);
  assert.ok(fourth.retryAfterSeconds >= 59);

  // Even after original window expires, progressive cooldown keeps abuser blocked.
  assert.equal(limiter.consume("ip1", strictPolicy, 15_000).allowed, false);
  // After cooldown ends, access recovers cleanly.
  assert.equal(limiter.consume("ip1", strictPolicy, 70_000).allowed, true);

  // Bounded capacity prevents memory exhaustion under IP-spray flood.
  for (let i = 0; i < 150; i += 1) {
    limiter.consume(`flood-${i}`, strictPolicy, 80_000 + i);
  }
  assert.ok(limiter.size() <= 100);
});

test("content sort helper orders by newest, oldest, and recent comment/interaction timestamps", async () => {
  const { sortContentItems, toTimestampMs } = await import("../../src/lib/sort-items.mjs");

  assert.equal(toTimestampMs({ seconds: 100, nanoseconds: 500_000_000 }), 100_500);
  assert.equal(toTimestampMs({ toMillis: () => 42_000 }), 42_000);
  assert.equal(toTimestampMs("invalid-date"), 0);

  const posts = [
    { id: "old-active", createdAt: 1000, lastCommentAt: 9000 },
    { id: "mid", createdAt: 3000, lastCommentAt: 0 },
    { id: "new-quiet", createdAt: 5000, lastCommentAt: 0 },
  ];

  assert.deepEqual(
    sortContentItems(posts, "newest", { getCreatedAt: (p) => p.createdAt }).map((p) => p.id),
    ["new-quiet", "mid", "old-active"],
  );
  assert.deepEqual(
    sortContentItems(posts, "oldest", { getCreatedAt: (p) => p.createdAt }).map((p) => p.id),
    ["old-active", "mid", "new-quiet"],
  );
  assert.deepEqual(
    sortContentItems(posts, "recent", {
      getCreatedAt: (p) => p.createdAt,
      getInteractionAt: (p, createdMs) => Math.max(p.lastCommentAt, createdMs),
    }).map((p) => p.id),
    ["old-active", "new-quiet", "mid"],
  );
});

test("firestore.rules blocks self-reporting and allows checking absent follow/block docs, and src has no native browser popups", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /function isNotSelfReport\(data\)/);
  assert.match(rules, /&& isNotSelfReport\(incoming\(\)\)/);
  assert.match(rules, /match \/follows\/\{followId\}[\s\S]*?allow get:\s*if isVerifiedUser\(\)[\s\S]*?resource == null/);
  assert.match(rules, /match \/userBlocks\/\{blockId\}[\s\S]*?allow get:\s*if isVerifiedUser\(\)[\s\S]*?resource == null/);

  const srcRoot = new URL("../../src", import.meta.url).pathname;
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) files.push(full);
    }
  };
  walk(srcRoot);
  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(content, /window\.(alert|confirm|prompt)\(/, `Unexpected native browser popup in ${file}`);
  }
});
