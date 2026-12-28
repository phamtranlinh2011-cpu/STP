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

test("firestore.rules guards optional JWT claim lookups and locks client claim collections", async () => {
  const fs = await import("node:fs");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /function hasNoPendingPasswordChange\(\)\s*\{\s*return !\('mustChangePassword' in request\.auth\.token\)\s*\|\|\s*request\.auth\.token\.mustChangePassword != true;\s*\}/);
  assert.match(rules, /'email_verified' in request\.auth\.token/);
  assert.match(rules, /'email' in request\.auth\.token/);
  const mustChangeOccurrences = rules.match(/request\.auth\.token\.mustChangePassword/g) ?? [];
  assert.equal(mustChangeOccurrences.length, 1, "mustChangePassword must only be accessed inside hasNoPendingPasswordChange()");
  assert.match(rules, /match \/clientUsernameClaims\/\{claimId\}[\s\S]*?allow get, list, update, delete: if false;[\s\S]*?sha256ClaimHex/);
  assert.match(rules, /match \/clientStudentIdClaims\/\{claimId\}[\s\S]*?allow get, list, update, delete: if false;[\s\S]*?sha256ClaimHex/);
});

test("storage.rules denies all direct client reads and writes (server-mediated upload only)", async () => {
  const fs = await import("node:fs");
  const storageRules = fs.readFileSync(new URL("../../storage.rules", import.meta.url), "utf8");
  for (const folder of ["avatars", "profile-covers", "forum-images", "attachments", "news-images"]) {
    assert.match(storageRules, new RegExp(`match \\/${folder}\\/`));
  }
  assert.doesNotMatch(storageRules, /allow\s+(read|write|create|update):\s*if\s+(?!false)/);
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

test("anti-DDoS rate limiter enforces Vercel-trusted IP precedence, shared evaluator, penalties, and bounded memory", async () => {
  const {
    classifyApiPolicy,
    createSlidingRateLimiter,
    evaluateSlidingWindowState,
    extractClientIpFromHeaders,
    isAllowedApiMethod,
    isExtractedRealIp,
  } = await import("../../src/lib/security/rate-limit-core.mjs");

  assert.equal(
    extractClientIpFromHeaders({ "x-forwarded-for": "203.0.113.10, 10.0.0.1", "user-agent": "Mozilla" }),
    "203.0.113.10",
  );
  // By default on Vercel, spoofed cf-connecting-ip must NOT override Vercel-managed headers.
  assert.equal(
    extractClientIpFromHeaders({
      "cf-connecting-ip": "2001:DB8::1",
      "x-vercel-forwarded-for": "198.51.100.7",
      "x-forwarded-for": "1.2.3.4",
    }),
    "198.51.100.7",
  );
  assert.equal(
    extractClientIpFromHeaders({ "cf-connecting-ip": "2001:DB8::1", "x-forwarded-for": "1.2.3.4" }),
    "1.2.3.4",
  );
  // Only honor cf-connecting-ip first when explicitly behind a trusted Cloudflare proxy.
  assert.equal(
    extractClientIpFromHeaders(
      { "cf-connecting-ip": "2001:DB8::1", "x-vercel-forwarded-for": "198.51.100.7", "x-forwarded-for": "1.2.3.4" },
      { trustCloudflareProxy: true },
    ),
    "2001:db8::1",
  );
  // Reject malformed IP values and fall back cleanly to UA/lang bucket.
  const invalidFallback = extractClientIpFromHeaders({
    "x-vercel-forwarded-for": "999.999.1.1",
    "x-forwarded-for": "::::",
    "user-agent": "Bot/1.0",
  });
  assert.match(invalidFallback, /^ua:[0-9a-f]{8}$/);
  assert.equal(isExtractedRealIp(invalidFallback), false);
  assert.equal(isExtractedRealIp("198.51.100.7"), true);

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

  // Shared Firestore state evaluator preserves progressive cooldown across serverless instances.
  const step1 = evaluateSlidingWindowState(null, strictPolicy, 1000);
  const step2 = evaluateSlidingWindowState(step1.state, strictPolicy, 2000);
  const step3 = evaluateSlidingWindowState(step2.state, strictPolicy, 3000);
  const step4 = evaluateSlidingWindowState(step3.state, strictPolicy, 4000);
  assert.equal(step4.decision.allowed, false);
  assert.equal(step4.decision.penalized, true);
  assert.equal(evaluateSlidingWindowState(step4.state, strictPolicy, 20_000).decision.allowed, false);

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

test("firestore.rules blocks self-reporting, binds social get IDs to auth UID, locks notifications create to admin, and has no native browser popups", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /match \/reports\/\{reportId\}[\s\S]*?allow create: if false;/);
  const reportsRoute = fs.readFileSync(new URL("../../src/app/api/reports/route.ts", import.meta.url), "utf8");
  assert.match(reportsRoute, /targetId === decoded\.uid/);
  assert.match(reportsRoute, /String\(targetSnap\.get\("authorId"\) \|\| ""\) === decoded\.uid/);
  assert.match(rules, /match \/forumReactions\/\{reactionId\}[\s\S]*?isOwnedBySuffix\(reactionId, request\.auth\.uid\)/);
  assert.match(rules, /match \/userBlocks\/\{blockId\}[\s\S]*?isOwnedByPrefix\(blockId, request\.auth\.uid\)/);
  assert.match(rules, /match \/follows\/\{followId\}[\s\S]*?allow get:\s*if isVerifiedUser\(\) && isValidId\(followId\);[\s\S]*?allow list:\s*if isVerifiedUser\(\);[\s\S]*?allow create, update, delete:\s*if false;/);
  assert.match(rules, /match \/notifications\/\{notificationId\}[\s\S]*?allow create:\s*if isValidId\(notificationId\)\s*&& isAdmin\(\)\s*&& isValidNotificationCreate\(incoming\(\)\);/);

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
    assert.doesNotMatch(content, /window\.(alert|confirm|prompt|open)\(/, `Unexpected native browser popup in ${file}`);
  }
});

test("server media re-encoding decodes, resizes, strips EXIF, and rejects malformed images", async () => {
  const sharp = (await import("sharp")).default;
  const { reencodeValidatedImage } = await import("../../src/lib/media-reencode.mjs");

  // Create a synthetic JPEG containing explicit EXIF metadata marker
  const rawWithExif = await sharp({
    create: { width: 48, height: 32, channels: 3, background: { r: 22, g: 120, b: 200 } },
  })
    .withExif({ IFD0: { ImageDescription: "SENSITIVE_GPS_TAG" } })
    .jpeg()
    .toBuffer();

  assert.ok(rawWithExif.includes(Buffer.from("SENSITIVE_GPS_TAG")), "fixture should embed EXIF tag before re-encoding");

  const reencoded = await reencodeValidatedImage(rawWithExif, "image/jpeg", "avatar");
  assert.equal(reencoded.contentType, "image/jpeg");
  assert.equal(reencoded.extension, "jpg");
  const outMeta = await sharp(reencoded.buffer).metadata();
  assert.equal(outMeta.width, 48);
  assert.equal(outMeta.height, 32);
  assert.equal(outMeta.exif, undefined, "re-encoded output must strip EXIF metadata");
  assert.equal(reencoded.buffer.includes(Buffer.from("SENSITIVE_GPS_TAG")), false, "re-encoding must strip EXIF metadata");

  // Fake headers and malformed image streams must be rejected
  await assert.rejects(
    () => reencodeValidatedImage(Buffer.from("<script>alert(1)</script>"), "image/png", "forum"),
  );
  await assert.rejects(
    () => reencodeValidatedImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), "image/png", "forum"),
  );
});

test("counters/memberId and member profiles enforce atomic SHA-256 bound onboarding in firestore.rules and support server sync plus client fallback", async () => {
  const fs = await import("node:fs");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  const counterBlockMatch = rules.match(/match \/counters\/\{counterId\}\s*\{([\s\S]*?)\n    \}/);
  assert.ok(counterBlockMatch, "match /counters/{counterId} block must exist in firestore.rules");
  const counterBlock = counterBlockMatch[1];
  assert.match(counterBlock, /allow\s+get:\s*if\s+isValidId\(counterId\)\s*&&\s*counterId\s*==\s*'memberId';/);
  assert.match(counterBlock, /allow\s+list,\s*delete:\s*if\s+false;/);
  assert.match(counterBlock, /canAllocateSequentialMemberId\(incoming\(\)\.lastMemberId\)/);
  assert.match(counterBlock, /incoming\(\)\.current\s*>=\s*existing\(\)\.current\s*\+\s*1/);

  const userBlockMatch = rules.match(/match \/users\/\{uid\}\s*\{([\s\S]*?)\n    \}/);
  assert.ok(userBlockMatch, "match /users/ block must exist in firestore.rules");
  assert.match(userBlockMatch[1], /getAfter\(\/databases\/\$\(database\)\/documents\/publicProfiles\/\$\(incoming\(\)\.memberId\)\)\.data\.uid\s*==\s*uid/);
  assert.match(userBlockMatch[1], /clientUsernameClaims\/\$\(sha256ClaimHex\(incoming\(\)\.username\.lower\(\)\)\)/);
  assert.match(rules, /receivedLikesCount == 0/);

  const publicBlockMatch = rules.match(/match \/publicProfiles\/\{memberId\}\s*\{([\s\S]*?)\n    \}/);
  assert.ok(publicBlockMatch, "match /publicProfiles/ block must exist in firestore.rules");
  assert.match(publicBlockMatch[1], /!exists\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)/);
  assert.match(publicBlockMatch[1], /getAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)\.data\.memberId\s*==\s*memberId/);

  const privateBlockMatch = rules.match(/match \/privateUsers\/\{uid\}\s*\{([\s\S]*?)\n    \}/);
  assert.ok(privateBlockMatch, "match /privateUsers/ block must exist in firestore.rules");
  assert.match(privateBlockMatch[1], /clientStudentIdClaims\/\$\(sha256ClaimHex\(incoming\(\)\.studentId\.upper\(\)\)\)/);

  const clientOnboarding = fs.readFileSync(new URL("../../src/lib/firebase/onboarding.ts", import.meta.url), "utf8");
  assert.match(clientOnboarding, /fetch\("\/api\/account\/sync"/);
  assert.match(clientOnboarding, /runClientAtomicOnboarding/);
  assert.match(clientOnboarding, /runTransaction\(/);
  assert.match(clientOnboarding, /sha256Hex/);

  const serverCounterHelper = fs.readFileSync(new URL("../../src/lib/firebase/server-member-counter.ts", import.meta.url), "utf8");
  assert.match(serverCounterHelper, /MAX_MEMBER_ID_NUMBER\s*=\s*999_999/);
  assert.match(serverCounterHelper, /db\.collection\("counters"\)\.doc\("memberId"\)/);
});

test("deletion script verifies claim ownership (A2) and monthly Premium approvals grant +30 days instead of permanent (A3)", async () => {
  const fs = await import("node:fs");
  const deletionWorker = fs.readFileSync(new URL("../../scripts/process-account-deletions.mjs", import.meta.url), "utf8");
  assert.match(deletionWorker, /claimCandidates/);
  assert.match(deletionWorker, /ownerUid === uid/);
  assert.match(deletionWorker, /claimsSkippedMismatch/);

  const rankRoute = fs.readFileSync(new URL("../../src/app/api/admin/users/rank/route.ts", import.meta.url), "utf8");
  assert.match(rankRoute, /MONTHLY_PREMIUM_SECONDS\s*=\s*30\s*\*\s*86400/);
  assert.match(rankRoute, /computeGrantedPremiumExpiresAtMs/);
  assert.match(rankRoute, /Monthly upgrade request approval cannot grant permanent Premium/);
  assert.match(rankRoute, /effectiveDurationMode === "permanent"/);

  const adminUsersPage = fs.readFileSync(new URL("../../src/app/(workspace)/admin/users/page.tsx", import.meta.url), "utf8");
  assert.match(adminUsersPage, /setPendingPermanentPremium/);
  assert.match(adminUsersPage, /computeGrantedPremiumExpiresAtMs/);
  assert.match(adminUsersPage, /"approve",\s*"monthly"/);
  assert.match(adminUsersPage, /Duyệt \+30 ngày \(Tháng\)/);
  assert.match(adminUsersPage, /Cấp vĩnh viễn/);

  const { computeGrantedPremiumExpiresAtMs } = await import("../../src/lib/redeem-code.mjs");
  const now = 1_700_000_000_000;
  const thirtyDaysMs = 30 * 86400 * 1000;
  assert.equal(
    computeGrantedPremiumExpiresAtMs({ currentRank: "free", currentExpiresAt: null, durationSeconds: 30 * 86400, nowMs: now }),
    now + thirtyDaysMs,
  );
  const existingFuture = now + 10 * 86400 * 1000;
  assert.equal(
    computeGrantedPremiumExpiresAtMs({ currentRank: "premium", currentExpiresAt: existingFuture, durationSeconds: 30 * 86400, nowMs: now }),
    existingFuture + thirtyDaysMs,
  );
  const existingExpired = now - 2 * 86400 * 1000;
  assert.equal(
    computeGrantedPremiumExpiresAtMs({ currentRank: "premium", currentExpiresAt: existingExpired, durationSeconds: 30 * 86400, nowMs: now }),
    now + thirtyDaysMs,
  );
});

test("Cloudflare Turnstile validator enforces hostname, environment, and action binding", async () => {
  const {
    getAllowedTurnstileHostnames,
    isTurnstileRequiredOnRegisterCore,
    validateTurnstileVerifyResult,
  } = await import("../../src/lib/security/turnstile-core.mjs");

  assert.equal(isTurnstileRequiredOnRegisterCore({ NODE_ENV: "production" }), false);
  assert.equal(isTurnstileRequiredOnRegisterCore({ NODE_ENV: "production", TURNSTILE_ENFORCE: "true" }), true);
  assert.equal(isTurnstileRequiredOnRegisterCore({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAA" }), true);
  assert.equal(isTurnstileRequiredOnRegisterCore({ TURNSTILE_SECRET_KEY: "0x4BBB" }), true);

  const prodHosts = getAllowedTurnstileHostnames({
    NODE_ENV: "production",
    APP_URL: "https://ais-pre-demo.run.app",
    TURNSTILE_ALLOWED_HOSTNAMES: "localhost,preview.example.com",
  });
  assert.ok(prodHosts.includes("tdtu-phi.vercel.app"));
  assert.ok(prodHosts.includes("ais-pre-demo.run.app"));
  assert.ok(prodHosts.includes("preview.example.com"));
  assert.equal(prodHosts.includes("localhost"), false);
  assert.equal(prodHosts.includes("127.0.0.1"), false);

  const devHosts = getAllowedTurnstileHostnames({ NODE_ENV: "development" });
  assert.ok(devHosts.includes("localhost"));

  assert.equal(
    validateTurnstileVerifyResult(
      { success: true, hostname: "tdtu-phi.vercel.app", action: "register" },
      { allowedHostnames: prodHosts, expectedAction: "register" },
    ).ok,
    true,
  );
  assert.equal(
    validateTurnstileVerifyResult(
      { success: true, hostname: "localhost", action: "register" },
      { allowedHostnames: prodHosts, expectedAction: "register" },
    ).reason,
    "hostname_mismatch",
  );
  assert.equal(
    validateTurnstileVerifyResult(
      { success: true, hostname: "tdtu-phi.vercel.app", action: "login" },
      { allowedHostnames: prodHosts, expectedAction: "register" },
    ).reason,
    "action_mismatch",
  );
  assert.equal(
    validateTurnstileVerifyResult(
      { success: false, hostname: "tdtu-phi.vercel.app", action: "register" },
      { allowedHostnames: prodHosts, expectedAction: "register" },
    ).reason,
    "verification_failed",
  );
});

test("server routes fail closed on missing Firebase Admin and rules lock direct writes on server-only collections", async () => {
  const fs = await import("node:fs");
  const chatRoute = fs.readFileSync(new URL("../../src/app/api/chat/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(chatRoute, /memoryQuota/);
  assert.match(chatRoute, /if\s*\(\s*!hasAdminCredentials\s*\)/);
  assert.match(chatRoute, /readOwnProfileViaRest/);
  assert.match(chatRoute, /AI_DAILY_LIMIT_FREE/);
  assert.match(chatRoute, /status:\s*503/);

  const drlRoute = fs.readFileSync(new URL("../../src/app/api/drl/scan/route.ts", import.meta.url), "utf8");
  assert.match(drlRoute, /if\s*\(\s*!hasAdminCredentials\s*\)/);

  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /match \/forumReactions\/\{reactionId\}[\s\S]*?allow update: if false;/);
  assert.match(rules, /match \/forumReactions\/\{reactionId\}[\s\S]*?getAfter\(\/databases\/\$\(database\)\/documents\/forumPosts\/\$\(incoming\(\)\.postId\)\)\.data\.reactionCount/);
  assert.match(rules, /match \/forumReactions\/\{reactionId\}[\s\S]*?getAfter\(\/databases\/\$\(database\)\/documents\/forumPosts\/\$\(existing\(\)\.postId\)\)\.data\.reactionCount/);
  assert.match(rules, /match \/userBlocks\/\{blockId\}[\s\S]*?allow update: if false;/);
  assert.match(rules, /match \/follows\/\{followId\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(rules, /match \/forumPosts\/\{postId\}[\s\S]*?allow create: if false;/);
  assert.match(rules, /match \/forumComments\/\{commentId\}[\s\S]*?allow create: if false;/);
  assert.match(rules, /match \/reports\/\{reportId\}[\s\S]*?allow create: if false;/);
  for (const serverOnly of ["rateLimits", "mediaUploadUsage", "mediaSignUsage", "searchUsage", "aiChatUsage", "toolSecrets", "serverSecrets"]) {
    assert.match(rules, new RegExp(`match \\/${serverOnly}\\/\\{[A-Za-z]+\\}\\s*\\{\\s*allow read, write: if false;\\s*\\}`));
  }

  const aiConfigRoute = fs.readFileSync(new URL("../../src/app/api/admin/ai-config/route.ts", import.meta.url), "utf8");
  assert.match(aiConfigRoute, /if\s*\(\s*!hasAdminCredentials\s*\)/);
  assert.match(aiConfigRoute, /if\s*\(\s*!actor\.isSuperAdmin\s*\)/);
});

test("firestore.rules permits server-indexed search metadata on updates while keeping search fields server-immutable", async () => {
  const fs = await import("node:fs");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /function isValidSearchMeta\(data\)/);
  for (const fn of [
    "isValidForumPostUpdate",
    "isValidNewsUpdate",
    "isValidOpportunityUpdate",
    "isValidToolUpdate",
    "isValidMaterialUpdate",
  ]) {
    const fnMatch = rules.match(new RegExp(`function ${fn}\\(data\\)\\s*\\{([\\s\\S]*?)\\n\\s*\\}`));
    assert.ok(fnMatch, `${fn} must exist in firestore.rules`);
    assert.match(fnMatch[1], /'searchTokens'/);
    assert.match(fnMatch[1], /'searchIndexedAt'/);
    assert.match(fnMatch[1], /isValidSearchMeta\(data\)/);
  }
  assert.match(rules, /match \/forumPosts\/\{postId\}[\s\S]*?!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['searchTokens', 'searchIndexedAt'\]\)/);
  assert.match(rules, /match \/materials\/\{materialId\}[\s\S]*?!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['searchTokens', 'searchIndexedAt'\]\)/);
});

test("firestore.rules permits server-stamped lastCommentAt on forumPosts updates while blocking client mutation", async () => {
  const fs = await import("node:fs");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  const fnMatch = rules.match(/function isValidForumPostUpdate\(data\)\s*\{([\s\S]*?)\n\s*\}/);
  assert.ok(fnMatch, "isValidForumPostUpdate must exist in firestore.rules");
  assert.match(fnMatch[1], /'lastCommentAt'/);
  assert.match(fnMatch[1], /\(!\('lastCommentAt' in data\) \|\| data\.lastCommentAt is timestamp\)/);
  assert.match(
    rules,
    /match \/forumPosts\/\{postId\}[\s\S]*?!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['lastCommentAt'\]\)/,
  );
});

test("maintenance script config helper falls back to firebase-applet-config.json database and storage bucket", async () => {
  const fs = await import("node:fs");
  const appletConfig = JSON.parse(fs.readFileSync(new URL("../../firebase-applet-config.json", import.meta.url), "utf8"));
  const { resolveDatabaseId, resolveStorageBucket } = await import("../../scripts/lib/applet-config.mjs");

  assert.equal(resolveDatabaseId({}), appletConfig.firestoreDatabaseId);
  assert.equal(resolveDatabaseId({ NEXT_PUBLIC_FIREBASE_DATABASE_ID: "custom-db" }), "custom-db");
  assert.equal(resolveStorageBucket({}), appletConfig.storageBucket);
  assert.equal(resolveStorageBucket({ NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "custom-bucket" }), "custom-bucket");
});

test("bookmarks lock direct client creates in firestore.rules, enforce rank quotas on /api/bookmarks, and keep 1B Premium tool modal", async () => {
  const fs = await import("node:fs");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /match \/bookmarks\/\{bookmarkId\}[\s\S]*?allow create: if false;/);
  assert.match(rules, /match \/bookmarks\/\{bookmarkId\}[\s\S]*?allow update: if false;/);

  const bookmarksRoute = fs.readFileSync(new URL("../../src/app/api/bookmarks/route.ts", import.meta.url), "utf8");
  assert.match(bookmarksRoute, /export async function POST\(/);
  assert.match(bookmarksRoute, /getBookmarkLimitForRank/);
  assert.match(bookmarksRoute, /runTransaction/);
  assert.match(bookmarksRoute, /BOOKMARK_LIMIT_REACHED/);

  const bookmarkButton = fs.readFileSync(new URL("../../src/components/layout/bookmark-button.tsx", import.meta.url), "utf8");
  assert.match(bookmarkButton, /fetch\("\/api\/bookmarks"/);
  assert.match(bookmarkButton, /BOOKMARK_LIMIT_REACHED/);
  assert.match(bookmarkButton, /isFirebaseAdminAvailable/);
  assert.doesNotMatch(bookmarkButton, /\bsetDoc\(/);

  const toolsPage = fs.readFileSync(new URL("../../src/app/(workspace)/tools/page.tsx", import.meta.url), "utf8");
  assert.match(toolsPage, /isPremium && !canAccessPremium/);
  assert.match(toolsPage, /setDeniedTool\(item\)/);
  assert.match(toolsPage, /premium-tool-denied-title/);
  assert.match(toolsPage, /\/api\/tools\/\$\{encodeURIComponent\(item\.id\)\}\/access/);
});

test("forum posts and reports use rate-limited server APIs, account deletion cleans upgradeRequests and redemptions, and register limit is 10", async () => {
  const fs = await import("node:fs");
  const postRoute = fs.readFileSync(new URL("../../src/app/api/forum/post/route.ts", import.meta.url), "utf8");
  assert.match(postRoute, /export async function POST\(/);
  assert.match(postRoute, /export async function PATCH\(/);
  assert.match(postRoute, /forum-post-create/);
  assert.match(postRoute, /forum-post-edit/);

  const reportsRoute = fs.readFileSync(new URL("../../src/app/api/reports/route.ts", import.meta.url), "utf8");
  assert.match(reportsRoute, /export async function POST\(/);
  assert.match(reportsRoute, /report-create/);
  assert.match(reportsRoute, /REPORT_ALREADY_OPEN/);

  const { classifyApiPolicy } = await import("../../src/lib/security/rate-limit-core.mjs");
  assert.equal(classifyApiPolicy("/api/reports", "POST").bucket, "write");
  assert.equal(classifyApiPolicy("/api/forum/post", "POST").maxBodyBytes, 32_768);

  const deletionWorker = fs.readFileSync(new URL("../../scripts/process-account-deletions.mjs", import.meta.url), "utf8");
  assert.match(deletionWorker, /upgradeRequests/);
  assert.match(deletionWorker, /redemptions/);

  const registerRoute = fs.readFileSync(new URL("../../src/app/api/register/route.ts", import.meta.url), "utf8");
  assert.match(registerRoute, /if\s*\(\s*count\s*>=\s*10\s*\)\s*return true;/);

  assert.equal(fs.existsSync(new URL("../../.gitignore", import.meta.url)), true);
  const gitignore = fs.readFileSync(new URL("../../.gitignore", import.meta.url), "utf8");
  assert.match(gitignore, /\.env\.local/);
});

test("premium tools store URLs in server-only toolSecrets and enforce rank/admin entitlement + social connections privacy", async () => {
  const fs = await import("node:fs");
  const { classifyApiPolicy } = await import("../../src/lib/security/rate-limit-core.mjs");
  assert.equal(classifyApiPolicy("/api/tools/tool_1/access", "POST").bucket, "write");

  const toolAccessRoute = fs.readFileSync(new URL("../../src/app/api/tools/[id]/access/route.ts", import.meta.url), "utf8");
  assert.match(toolAccessRoute, /if\s*\(\s*!hasAdminCredentials\s*\)/);
  assert.match(toolAccessRoute, /status:\s*503/);
  assert.match(toolAccessRoute, /PREMIUM_REQUIRED/);
  assert.match(toolAccessRoute, /collection\("toolSecrets"\)/);
  assert.match(toolAccessRoute, /safeExternalUrl/);

  const adminToolsRoute = fs.readFileSync(new URL("../../src/app/api/admin/tools/route.ts", import.meta.url), "utf8");
  assert.match(adminToolsRoute, /if\s*\(\s*!hasAdminCredentials\s*\)/);
  assert.match(adminToolsRoute, /collection\("toolSecrets"\)/);
  assert.match(adminToolsRoute, /hasProtectedUrl/);

  const connectionsRoute = fs.readFileSync(new URL("../../src/app/api/social/connections/route.ts", import.meta.url), "utf8");
  assert.match(connectionsRoute, /if\s*\(\s*!hasAdminCredentials\s*\)/);
  assert.match(connectionsRoute, /profileVisibility/);
  assert.match(connectionsRoute, /collection\("userBlocks"\)/);

  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /function isActivePremiumUser\(\)/);
  assert.match(rules, /function isValidPremiumToolLink\(data\)/);
  assert.match(rules, /match \/premiumToolLinks\/\{toolId\}[\s\S]*?allow get: if request\.auth != null && isValidId\(toolId\) && \(isAdmin\(\) \|\| isActivePremiumUser\(\)\);[\s\S]*?allow list: if isAdmin\(\);[\s\S]*?allow create, update: if request\.auth != null && isValidId\(toolId\) && isValidPremiumToolLink\(incoming\(\)\) && isAdmin\(\);[\s\S]*?allow delete: if request\.auth != null && isValidId\(toolId\) && isAdmin\(\);/);
});

test("next.config.ts defines Content-Security-Policy (iFrame-compatible) and hardening headers", async () => {
  const fs = await import("node:fs");
  const nextConfig = fs.readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
  assert.match(nextConfig, /key:\s*"Content-Security-Policy"/);
  assert.match(nextConfig, /frame-ancestors 'self' https:\/\/aistudio\.google\.com/);
  assert.match(nextConfig, /key:\s*"Cross-Origin-Opener-Policy",\s*value:\s*"same-origin-allow-popups"/);
  assert.match(nextConfig, /key:\s*"X-Content-Type-Options",\s*value:\s*"nosniff"/);
  assert.match(nextConfig, /key:\s*"Referrer-Policy",\s*value:\s*"strict-origin-when-cross-origin"/);
  assert.match(nextConfig, /key:\s*"Permissions-Policy"/);
  assert.doesNotMatch(nextConfig, /X-Frame-Options/);
});

test("opportunities enforce admin-only image uploads, signed reads, validated rules fields, and safe rich-text rendering", async () => {
  const fs = await import("node:fs");
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  for (const fn of ["isValidOpportunityCreate", "isValidOpportunityUpdate"]) {
    const match = rules.match(new RegExp(`function ${fn}\\(data\\)\\s*\\{([\\s\\S]*?)\\n\\s*\\}`));
    assert.ok(match, `${fn} must exist in firestore.rules`);
    assert.match(match[1], /'details'/);
    assert.match(match[1], /'imageUrl'/);
    assert.match(match[1], /'imagePath'/);
    assert.match(match[1], /\^https:\/\/\.\*\$/);
    assert.match(match[1], /opportunity-images/);
  }
  assert.match(
    rules,
    /match \/opportunities\/\{opportunityId\}[\s\S]*?affectedKeys\(\)\.hasOnly\(\['title', 'summary', 'details', 'moreDetails', 'category', 'reward', 'deadline', 'sourceUrl', 'imageUrl', 'imagePath', 'hasUploadedMedia', 'verified', 'status', 'updatedAt'\]\)/,
  );
  assert.match(
    rules,
    /match \/opportunityMedia\/\{opportunityId\}[\s\S]*?allow list: if false;[\s\S]*?data:image\/\(webp\|jpeg\|png\);base64/,
  );

  const uploadRoute = fs.readFileSync(new URL("../../src/app/api/media/upload/route.ts", import.meta.url), "utf8");
  assert.match(uploadRoute, /purpose === "opportunity" && !isAdmin/);
  assert.match(uploadRoute, /opportunity-images/);

  const signRoute = fs.readFileSync(new URL("../../src/app/api/media/sign/route.ts", import.meta.url), "utf8");
  assert.match(signRoute, /opportunityIds/);
  assert.match(signRoute, /signedOpportunities/);

  for (const rel of [
    "../../src/components/ui/safe-rich-text.tsx",
    "../../src/app/(workspace)/opportunities/page.tsx",
    "../../src/app/(workspace)/admin/page.tsx",
  ]) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), "utf8");
    assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
    assert.doesNotMatch(src, /\.innerHTML\s*=/);
  }
});

test("medium security hardening pass (B1, B2, B4, B8, B9, B10, B11, B12, B13, B14)", async () => {
  const fs = await import("node:fs");
  const {
    GLOBAL_API_BURST_POLICY,
    USER_API_BURST_POLICY,
    extractBearerSubjectKey,
  } = await import("../../src/lib/security/rate-limit-core.mjs");

  // B1: Turnstile fails closed when Firestore config read fails
  const turnstileSrc = fs.readFileSync(new URL("../../src/lib/security/turnstile.ts", import.meta.url), "utf8");
  assert.match(turnstileSrc, /export class TurnstileConfigReadError/);
  assert.match(turnstileSrc, /throw new TurnstileConfigReadError/);
  const registerSrc = fs.readFileSync(new URL("../../src/app/api/register/route.ts", import.meta.url), "utf8");
  assert.match(registerSrc, /TurnstileConfigReadError/);

  // B2: Username login limits by IP + username pair and checks Turnstile
  const loginRouteSrc = fs.readFileSync(new URL("../../src/app/api/auth/username-login/route.ts", import.meta.url), "utf8");
  assert.match(loginRouteSrc, /pair:\$\{ip\}:\$\{username\}/);
  assert.match(loginRouteSrc, /verifyTurnstileToken/);
  assert.match(loginRouteSrc, /TurnstileConfigReadError/);

  // B4: CSP removes wildcards, enforces 'self' under strict mode, and uses per-request script nonce
  const nextConfigSrc = fs.readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
  assert.doesNotMatch(nextConfigSrc, /\*\.google\.com/);
  assert.doesNotMatch(nextConfigSrc, /\*\.googleusercontent\.com/);
  assert.match(nextConfigSrc, /frame-ancestors 'self'/);
  const proxySrc = fs.readFileSync(new URL("../../src/proxy.ts", import.meta.url), "utf8");
  assert.match(proxySrc, /x-nonce/);
  assert.match(proxySrc, /'nonce-\$\{nonce\}' 'strict-dynamic'/);
  const layoutSrc = fs.readFileSync(new URL("../../src/app/layout.tsx", import.meta.url), "utf8");
  assert.match(layoutSrc, /nonce=\{nonce\}/);

  // B8: Editing Premium tool preserves toolSecrets unless clearProtectedUrl is explicit
  const adminToolsSrc = fs.readFileSync(new URL("../../src/app/api/admin/tools/route.ts", import.meta.url), "utf8");
  assert.match(adminToolsSrc, /clearProtectedUrl/);
  assert.match(adminToolsSrc, /shouldPreserveProtectedUrl/);
  const adminPageSrc = fs.readFileSync(new URL("../../src/app/(workspace)/admin/page.tsx", import.meta.url), "utf8");
  assert.match(adminPageSrc, /clearEditToolProtectedUrl/);

  // B9: Incremental contributionStats counter and paginated ranking fallback
  const rankingApiSrc = fs.readFileSync(new URL("../../src/app/api/ranking/route.ts", import.meta.url), "utf8");
  assert.match(rankingApiSrc, /CONTRIBUTION_STATS_COLLECTION/);
  assert.match(rankingApiSrc, /startAfter\(cursor\)/);
  const rankingPageSrc = fs.readFileSync(new URL("../../src/app/(workspace)/ranking/page.tsx", import.meta.url), "utf8");
  assert.match(rankingPageSrc, /contributionStats/);
  assert.match(rankingPageSrc, /startAfter\(cursor\)/);
  const rulesSrc = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rulesSrc, /match \/contributionStats\/\{uid\}/);
  const materialStatusRoute = fs.readFileSync(new URL("../../src/app/api/admin/materials/status/route.ts", import.meta.url), "utf8");
  assert.match(materialStatusRoute, /applyContributionDeltaInTransaction/);

  // B10: Soft-delete before batched cleanup and retryable delete
  const forumPostSrc = fs.readFileSync(new URL("../../src/app/api/forum/post/route.ts", import.meta.url), "utf8");
  assert.match(forumPostSrc, /status:\s*"deleting"/);
  assert.match(forumPostSrc, /cleanupLikesDone/);
  assert.match(forumPostSrc, /cleanupStatsDone/);
  assert.match(forumPostSrc, /withRetry/);
  const forumPageSrc = fs.readFileSync(new URL("../../src/app/(workspace)/forum/page.tsx", import.meta.url), "utf8");
  assert.match(forumPageSrc, /startAfter\(cursor\)/);

  // B11: Campus-friendly IP burst limit, per-account bucket, and optional shared KV REST limiter
  assert.ok(GLOBAL_API_BURST_POLICY.limit >= 250);
  assert.equal(USER_API_BURST_POLICY.limit, 120);
  const fakePayload = Buffer.from(JSON.stringify({ sub: "user_12345" })).toString("base64url");
  assert.match(extractBearerSubjectKey({ authorization: `Bearer a.${fakePayload}.c` }), /^sub:[0-9a-f]{8}$/);
  assert.equal(extractBearerSubjectKey({ authorization: "Bearer invalid" }), "");
  const rateLimitSrc = fs.readFileSync(new URL("../../src/lib/security/rate-limit.ts", import.meta.url), "utf8");
  assert.match(rateLimitSrc, /UPSTASH_REDIS_REST_URL/);
  assert.match(rateLimitSrc, /KV_REST_API_URL/);

  // B12: Comment and reaction notifications honor userBlocks in both directions
  const commentSrc = fs.readFileSync(new URL("../../src/app/api/forum/comment/route.ts", import.meta.url), "utf8");
  assert.match(commentSrc, /userBlocks/);
  assert.match(commentSrc, /isReplyBlocked/);
  assert.match(commentSrc, /isOwnerBlocked/);
  const reactionSrc = fs.readFileSync(new URL("../../src/app/api/forum/reaction/route.ts", import.meta.url), "utf8");
  assert.match(reactionSrc, /userBlocks/);
  assert.match(reactionSrc, /isBlocked/);

  // B13: Fallback global search loads 60 ordered items per collection and sorts by relevance + recency
  const searchSrc = fs.readFileSync(new URL("../../src/components/layout/global-search.tsx", import.meta.url), "utf8");
  assert.match(searchSrc, /FALLBACK_LIMIT_PER_COLLECTION = 60/);
  assert.match(searchSrc, /orderBy\("createdAt", "desc"\)/);
  assert.match(searchSrc, /relevanceScore/);

  // B14: CI uses Bun with frozen lockfile matching bun.lock
  const ciSrc = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ciSrc, /oven-sh\/setup-bun@v2/);
  assert.match(ciSrc, /bun install --frozen-lockfile/);
  assert.doesNotMatch(ciSrc, /npm install --no-audit --no-fund/);
});

test("account deletion schedule, privacy policy, follows API lock, and username cooldown/name sync (B15, B16, B17, C2)", async () => {
  const fs = await import("node:fs");

  // B15: Scheduled GitHub Actions workflow with failure alert and non-zero exit code on errors
  const deletionWorkflow = fs.readFileSync(new URL("../../.github/workflows/account-deletions.yml", import.meta.url), "utf8");
  assert.match(deletionWorkflow, /cron:\s*"15 2 \* \* \*"/);
  assert.match(deletionWorkflow, /if:\s*failure\(\)/);
  assert.match(deletionWorkflow, /ALERT_WEBHOOK_URL/);
  const deletionWorker = fs.readFileSync(new URL("../../scripts/process-account-deletions.mjs", import.meta.url), "utf8");
  assert.match(deletionWorker, /process\.exitCode = 1/);
  assert.match(deletionWorker, /contributionStats/);

  // B16: Privacy policy and /privacy page are finalized with retention, workflow, and contact info
  const privacyMd = fs.readFileSync(new URL("../../PRIVACY.md", import.meta.url), "utf8");
  assert.doesNotMatch(privacyMd, /cần bổ sung thông tin liên hệ/i);
  assert.match(privacyMd, /Thời hạn lưu trữ/i);
  assert.match(privacyMd, /13\/2023\/NĐ-CP/);
  const privacyPage = fs.readFileSync(new URL("../../src/app/(workspace)/privacy/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(privacyPage, /must publish contact details/i);
  assert.doesNotMatch(privacyPage, /cần bổ sung thông tin liên hệ/i);
  assert.match(privacyPage, /retentionRows/);

  // B17: follows locked to server APIs only
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /match \/follows\/\{followId\}[\s\S]*?allow create, update, delete: if false;/);
  const profilePage = fs.readFileSync(new URL("../../src/app/(workspace)/profile/[id]/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(profilePage, /setDoc\(followRef/);
  assert.doesNotMatch(profilePage, /deleteDoc\(followRef/);

  // C2: Old username held on 30-day cooldown and display name synced across posts/comments/materials
  const profileUpdateRoute = fs.readFileSync(new URL("../../src/app/api/profile/update/route.ts", import.meta.url), "utf8");
  assert.match(profileUpdateRoute, /USERNAME_COOLDOWN_MS/);
  assert.match(profileUpdateRoute, /status:\s*"cooldown"/);
  assert.match(profileUpdateRoute, /syncFieldByMatch\(db, "forumPosts", "authorId"/);
  assert.match(profileUpdateRoute, /syncFieldByMatch\(db, "forumComments", "authorId"/);
  assert.match(profileUpdateRoute, /syncFieldByMatch\(db, "materials", "authorId"/);
  const usernameLoginRoute = fs.readFileSync(new URL("../../src/app/api/auth/username-login/route.ts", import.meta.url), "utf8");
  assert.match(usernameLoginRoute, /claim\.get\("status"\) === "cooldown"/);
  const registerRoute = fs.readFileSync(new URL("../../src/app/api/register/route.ts", import.meta.url), "utf8");
  assert.match(registerRoute, /snap\.get\("status"\) === "cooldown"/);
});



