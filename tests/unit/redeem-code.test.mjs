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
