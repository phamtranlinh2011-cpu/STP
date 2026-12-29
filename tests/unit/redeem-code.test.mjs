import test from "node:test";
import assert from "node:assert/strict";
import {
  REDEEM_CODE_MAX_LENGTH,
  REDEEM_DURATION_OPTIONS,
  REDEEM_EXPIRY_OPTIONS,
  computeGrantedPremiumExpiresAtMs,
  isRedeemCodeExpired,
  isValidRedeemCode,
  normalizeRedeemCodeInput,
  parseRedeemSlots,
  resolveEffectiveUserRank,
} from "../../src/lib/redeem-code.mjs";

test("redeem code validation enforces max 15 chars and safe ID charset", () => {
  assert.equal(REDEEM_CODE_MAX_LENGTH, 15);
  assert.equal(normalizeRedeemCodeInput("  abc-12_z  "), "ABC-12_Z");
  assert.equal(isValidRedeemCode("ABC"), true);
  assert.equal(isValidRedeemCode("A12345678901234"), true); // 15 chars
  assert.equal(isValidRedeemCode("A123456789012345"), false); // 16 chars
  assert.equal(isValidRedeemCode(""), false);
  assert.equal(isValidRedeemCode("ABC DEF"), false);
  assert.equal(isValidRedeemCode("ABC/DEF"), false);
});

test("duration and expiry options match requested values exactly", () => {
  assert.deepEqual(
    REDEEM_DURATION_OPTIONS.map((item) => item.labelVi),
    ["1 ngày", "3 ngày", "5 ngày", "1 tuần", "3 tuần", "2 tháng", "3 tháng", "6 tháng", "1 năm", "không giới hạn"],
  );
  assert.deepEqual(
    REDEEM_EXPIRY_OPTIONS.map((item) => item.labelVi),
    ["3 giờ", "6 giờ", "12 giờ", "3 ngày", "1 tuần", "2 tuần", "1 tháng", "không giới hạn"],
  );
});

test("parseRedeemSlots accepts positive integers and rejects invalid inputs", () => {
  assert.equal(parseRedeemSlots("30"), 30);
  assert.equal(parseRedeemSlots(1), 1);
  assert.equal(parseRedeemSlots("0"), null);
  assert.equal(parseRedeemSlots("-5"), null);
  assert.equal(parseRedeemSlots("3.5"), null);
  assert.equal(parseRedeemSlots("abc"), null);
  assert.equal(parseRedeemSlots("100001"), null);
});

test("resolveEffectiveUserRank handles unlimited, active timed, and expired Premium", () => {
  const now = 1_800_000_000_000;
  assert.equal(resolveEffectiveUserRank("free", null, now), "free");
  assert.equal(resolveEffectiveUserRank("premium", null, now), "premium");
  assert.equal(resolveEffectiveUserRank("premium", undefined, now), "premium");
  assert.equal(resolveEffectiveUserRank("premium", now + 60_000, now), "premium");
  assert.equal(resolveEffectiveUserRank("premium", now - 1000, now), "free");
  assert.equal(resolveEffectiveUserRank("premium", { toMillis: () => now + 5000 }, now), "premium");
  assert.equal(resolveEffectiveUserRank("premium", { seconds: Math.floor(now / 1000) - 10 }, now), "free");
});

test("computeGrantedPremiumExpiresAtMs stacks active timed Premium and resets expired", () => {
  const now = 1_800_000_000_000;
  const oneDaySec = 86400;
  const oneDayMs = oneDaySec * 1000;

  assert.equal(
    computeGrantedPremiumExpiresAtMs({ currentRank: "free", currentExpiresAt: null, durationSeconds: oneDaySec, nowMs: now }),
    now + oneDayMs,
  );
  assert.equal(
    computeGrantedPremiumExpiresAtMs({ currentRank: "premium", currentExpiresAt: now + 2 * oneDayMs, durationSeconds: oneDaySec, nowMs: now }),
    now + 3 * oneDayMs,
  );
  assert.equal(
    computeGrantedPremiumExpiresAtMs({ currentRank: "premium", currentExpiresAt: now - oneDayMs, durationSeconds: oneDaySec, nowMs: now }),
    now + oneDayMs,
  );
  assert.equal(
    computeGrantedPremiumExpiresAtMs({ currentRank: "premium", currentExpiresAt: now + oneDayMs, durationSeconds: null, nowMs: now }),
    null,
  );
});

test("isRedeemCodeExpired handles unlimited and timestamp boundaries", () => {
  const now = 1_800_000_000_000;
  assert.equal(isRedeemCodeExpired(null, now), false);
  assert.equal(isRedeemCodeExpired(now + 1000, now), false);
  assert.equal(isRedeemCodeExpired(now, now), true);
  assert.equal(isRedeemCodeExpired(now - 1000, now), true);
});

test("server routes resolve expired Premium rank and redeem endpoint is strictly protected", async () => {
  const fs = await import("node:fs");
  const { classifyApiPolicy } = await import("../../src/lib/security/rate-limit-core.mjs");

  const rankCheckedFiles = [
    "../../src/app/api/chat/route.ts",
    "../../src/app/api/bookmarks/route.ts",
    "../../src/app/api/tools/[id]/access/route.ts",
    "../../src/app/api/account/sync/route.ts",
    "../../src/app/api/profile/[id]/route.ts",
    "../../src/app/api/social/connections/route.ts",
    "../../src/app/api/admin/users/rank/route.ts",
    "../../src/lib/ranking-core.mjs",
  ];
  for (const relPath of rankCheckedFiles) {
    const content = fs.readFileSync(new URL(relPath, import.meta.url), "utf8");
    assert.match(content, /resolveEffectiveUserRank\(/, `${relPath} must use resolveEffectiveUserRank`);
  }

  const chatRoute = fs.readFileSync(new URL("../../src/app/api/chat/route.ts", import.meta.url), "utf8");
  assert.match(chatRoute, /premiumExpiresAt/);

  const redeemPolicy = classifyApiPolicy("/api/account/redeem", "POST");
  assert.equal(redeemPolicy.bucket, "redeem");
  assert.ok(redeemPolicy.limit <= 10);

  const redeemRoute = fs.readFileSync(new URL("../../src/app/api/account/redeem/route.ts", import.meta.url), "utf8");
  assert.match(redeemRoute, /enforceSharedUserRateLimit/);
  assert.match(redeemRoute, /enforceSharedIpRateLimit/);
  assert.match(redeemRoute, /CODE_UNAVAILABLE/);

  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  const redeemBlock = rules.match(/match \/redeemCodes\/\{codeId\}\s*\{([\s\S]*?)\n    \}/);
  assert.ok(redeemBlock, "redeemCodes rule block must exist");
  assert.match(redeemBlock[1], /allow get: if isValidRedeemCodeId\(codeId\) && \(isSuperAdmin\(\) \|\| isVerifiedUser\(\)\);/);
  assert.match(redeemBlock[1], /allow list: if isSuperAdmin\(\);/);
  assert.match(redeemBlock[1], /isValidRedemptionCreate\(codeId, uid, incoming\(\)\)/);
  assert.match(redeemBlock[1], /incoming\(\)\.usedSlots == existing\(\)\.usedSlots \+ 1/);
  assert.match(rules, /isValidGrantedPremiumExpiry\(/);
  assert.match(rules, /isValidUserSelfRedeemUpdate\(uid, incoming\(\)\)/);

  const ciWorkflow = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ciWorkflow, /java-version:\s*"25"/);
});

