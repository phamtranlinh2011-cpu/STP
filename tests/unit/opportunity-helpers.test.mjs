import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_OPPORTUNITY_INCOME_UNIT,
  formatOpportunityDeadlineLabel,
  formatOpportunityIncome,
  formatOpportunityMorePath,
  normalizeOpportunityImageUrl,
  parseOpportunityIncome,
} from "../../src/lib/opportunity-helpers.mjs";

test("formatOpportunityIncome formats thousands VND and dollar per hour/month as requested", () => {
  assert.equal(DEFAULT_OPPORTUNITY_INCOME_UNIT, "k_vnd_hour");
  assert.equal(formatOpportunityIncome("34", "k_vnd_hour"), "Khoảng 34.000đ / giờ");
  assert.equal(formatOpportunityIncome("32", "k_vnd_hour"), "Khoảng 32.000đ / giờ");
  assert.equal(formatOpportunityIncome("4000", "k_vnd_month"), "Khoảng 4.000.000đ / tháng");
  assert.equal(formatOpportunityIncome("2", "usd_hour"), "Khoảng 2 dollar / giờ");
  assert.equal(formatOpportunityIncome("2.5", "usd_hour"), "Khoảng 2,5 dollar / giờ");
  assert.equal(formatOpportunityIncome("500", "usd_month"), "Khoảng 500 dollar / tháng");
  assert.equal(formatOpportunityIncome("", "k_vnd_hour"), "");
  assert.equal(formatOpportunityIncome("-5", "k_vnd_hour"), "");
  assert.equal(formatOpportunityIncome("abc", "k_vnd_hour"), "");
});

test("parseOpportunityIncome round-trips formatted income strings and ignores legacy text", () => {
  assert.deepEqual(parseOpportunityIncome("Khoảng 34.000đ / giờ"), {
    amount: "34",
    unit: "k_vnd_hour",
  });
  assert.deepEqual(parseOpportunityIncome("Khoảng 4.000.000đ / tháng"), {
    amount: "4000",
    unit: "k_vnd_month",
  });
  assert.deepEqual(parseOpportunityIncome("Khoảng 2 dollar / giờ"), {
    amount: "2",
    unit: "usd_hour",
  });
  assert.deepEqual(parseOpportunityIncome("Khoảng 500 dollar / tháng"), {
    amount: "500",
    unit: "usd_month",
  });
  assert.equal(parseOpportunityIncome("Học bổng 100%"), null);
});

test("formatOpportunityDeadlineLabel returns Hạn: không có when empty", () => {
  const fmt = (v) => (v ? "26/12/2026" : "—");
  assert.equal(formatOpportunityDeadlineLabel(undefined, fmt, false), "Hạn: không có");
  assert.equal(formatOpportunityDeadlineLabel(null, fmt, true), "Deadline: none");
  assert.equal(formatOpportunityDeadlineLabel(new Date(), fmt, false), "Hạn: 26/12/2026");
});

test("normalizeOpportunityImageUrl converts Google Drive share links cleanly", () => {
  assert.equal(
    normalizeOpportunityImageUrl("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view?usp=sharing"),
    "https://drive.google.com/uc?export=view&id=1AbCdEfGhIjKlMnOpQr",
  );
  assert.equal(normalizeOpportunityImageUrl("https://example.com/a.jpg"), "https://example.com/a.jpg");
  assert.equal(normalizeOpportunityImageUrl("http://example.com/a.jpg"), undefined);
  assert.equal(formatOpportunityMorePath("FulMHfz7cLcGl4RtsDIP"), "/opportunities/more?post=FulMHfz7cLcGl4RtsDIP");
});
