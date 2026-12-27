import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  AUDIT_LOG_RETENTION_DAYS,
  DEFAULT_MONTHLY_TARGET_VND,
  DONATION_LEDGER_RETENTION_DAYS,
  applyDonationAdjustment,
  formatVnd,
  getVietnamMonthKey,
  isOlderThanRetentionDays,
  resolveEffectiveDonationSummary,
} from "../../src/lib/donate/transparency-core.mjs";

test("donation transparency defaults to 550,000 VND monthly server goal and resets monthly counter on new month", () => {
  const decDate = new Date("2026-12-11T10:00:00+07:00");
  assert.equal(getVietnamMonthKey(decDate), "2026-12");

  const emptySummary = resolveEffectiveDonationSummary(null, decDate);
  assert.equal(emptySummary.monthlyTargetVnd, DEFAULT_MONTHLY_TARGET_VND);
  assert.equal(emptySummary.monthlyReceivedVnd, 0);
  assert.equal(emptySummary.totalReceivedVnd, 0);
  assert.equal(emptySummary.totalUsedVnd, 0);
  assert.equal(emptySummary.balanceVnd, 0);

  const rolledOverSummary = resolveEffectiveDonationSummary(
    {
      status: "published",
      monthlyTargetVnd: 550000,
      activeMonthKey: "2026-11",
      monthlyReceivedVnd: 420000,
      totalReceivedVnd: 1200000,
      totalUsedVnd: 550000,
    },
    decDate,
  );
  assert.equal(rolledOverSummary.activeMonthKey, "2026-12");
  assert.equal(rolledOverSummary.wasAutoResetForNewMonth, true);
  assert.equal(rolledOverSummary.monthlyReceivedVnd, 0);
  assert.equal(rolledOverSummary.monthlyProgressPct, 0);
  assert.equal(rolledOverSummary.monthlyRemainingVnd, 550000);
  assert.equal(rolledOverSummary.totalReceivedVnd, 1200000);
  assert.equal(rolledOverSummary.totalUsedVnd, 550000);
  assert.equal(rolledOverSummary.balanceVnd, 650000);
});

test("applyDonationAdjustment handles +, -, month rollover, and boundary checks", () => {
  const novDate = new Date("2026-11-28T10:00:00+07:00");
  const decDate = new Date("2026-12-01T00:05:00+07:00");

  const step1 = applyDonationAdjustment(
    null,
    { operation: "add_received", amountVnd: 300000 },
    novDate,
  );
  assert.equal(step1.activeMonthKey, "2026-11");
  assert.equal(step1.monthlyReceivedVnd, 300000);
  assert.equal(step1.totalReceivedVnd, 300000);
  assert.equal(step1.totalUsedVnd, 0);

  // Month changes from Nov -> Dec: monthlyReceivedVnd resets to 0 before applying +150,000
  const step2 = applyDonationAdjustment(
    step1,
    { operation: "add_received", amountVnd: 150000 },
    decDate,
  );
  assert.equal(step2.activeMonthKey, "2026-12");
  assert.equal(step2.monthlyReceivedVnd, 150000);
  assert.equal(step2.totalReceivedVnd, 450000);

  // Spend 200,000 on server cost
  const step3 = applyDonationAdjustment(
    step2,
    { operation: "add_spent", amountVnd: 200000 },
    decDate,
  );
  assert.equal(step3.monthlyReceivedVnd, 150000);
  assert.equal(step3.totalReceivedVnd, 450000);
  assert.equal(step3.totalUsedVnd, 200000);

  // Subtract received correction
  const step4 = applyDonationAdjustment(
    step3,
    { operation: "subtract_received", amountVnd: 50000, applyToMonth: true },
    decDate,
  );
  assert.equal(step4.monthlyReceivedVnd, 100000);
  assert.equal(step4.totalReceivedVnd, 400000);

  // Reject subtracting beyond totalReceivedVnd or totalUsedVnd
  assert.throws(
    () => applyDonationAdjustment(step4, { operation: "subtract_received", amountVnd: 500000 }, decDate),
    /AMOUNT_EXCEEDS_TOTAL_RECEIVED/,
  );
  assert.throws(
    () => applyDonationAdjustment(step4, { operation: "subtract_used", amountVnd: 250000 }, decDate),
    /AMOUNT_EXCEEDS_TOTAL_USED/,
  );
  assert.equal(formatVnd(550000), "550.000 đ");
});

test("firestore.rules restricts donationTransparency & donationLedger writes to admins, enforces 65d/90d retention deletes, and faq-data has 100 unique questions", () => {
  const rules = fs.readFileSync(path.join(process.cwd(), "firestore.rules"), "utf8");
  assert.match(rules, /match \/donationTransparency\/\{docId\}/);
  assert.match(rules, /function isValidDonationSummary\(data\)/);
  assert.match(rules, /match \/donationLedger\/\{entryId\}/);
  assert.match(rules, /function isValidDonationLedgerCreate\(data\)/);
  assert.match(rules, /match \/donationLedger\/\{entryId\}[\s\S]*?allow update: if false;[\s\S]*?duration\.value\(65, 'd'\)/);
  assert.match(rules, /match \/auditLogs\/\{logId\}[\s\S]*?allow update: if false;[\s\S]*?duration\.value\(90, 'd'\)/);

  assert.equal(DONATION_LEDGER_RETENTION_DAYS, 65);
  assert.equal(AUDIT_LOG_RETENTION_DAYS, 90);
  const now = Date.parse("2026-12-23T00:00:00Z");
  const dayMs = 24 * 60 * 60 * 1000;
  assert.equal(isOlderThanRetentionDays(now - 64 * dayMs, DONATION_LEDGER_RETENTION_DAYS, now), false);
  assert.equal(isOlderThanRetentionDays(now - 66 * dayMs, DONATION_LEDGER_RETENTION_DAYS, now), true);
  assert.equal(isOlderThanRetentionDays(now - 89 * dayMs, AUDIT_LOG_RETENTION_DAYS, now), false);
  assert.equal(isOlderThanRetentionDays(now - 91 * dayMs, AUDIT_LOG_RETENTION_DAYS, now), true);

  const faqSource = fs.readFileSync(path.join(process.cwd(), "src/lib/about/faq-data.ts"), "utf8");
  const questionMatches = faqSource.match(/questionVi:\s*"/g) ?? [];
  const idMatches = [...faqSource.matchAll(/^\s*id:\s*"([^"]+)",/gm)].map((match) => match[1]);
  assert.equal(questionMatches.length, 100, `Expected exactly 100 FAQs, found ${questionMatches.length}`);
  assert.equal(new Set(idMatches).size, 100, `Expected 100 unique FAQ ids, found ${new Set(idMatches).size}`);
});
