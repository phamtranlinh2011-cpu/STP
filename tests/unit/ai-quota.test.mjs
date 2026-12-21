import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildAiUsageSummary,
  computeNextUsageCount,
  computeRefundedUsageCount,
} from "../../src/lib/ai-quota-helpers.mjs";

test("AI quota counters increment and refund safely without going negative", () => {
  assert.equal(computeNextUsageCount(0), 1);
  assert.equal(computeNextUsageCount(1), 2);
  assert.throws(() => computeNextUsageCount(-1), /Invalid AI quota state/);
  assert.throws(() => computeNextUsageCount(1.5), /Invalid AI quota state/);

  assert.equal(computeRefundedUsageCount(2), 1);
  assert.equal(computeRefundedUsageCount(1), 0);
  assert.equal(computeRefundedUsageCount(0), 0);
  assert.equal(computeRefundedUsageCount(-3), 0);
});

test("buildAiUsageSummary formats Free and Premium limits consistently", () => {
  assert.deepEqual(buildAiUsageSummary({ used: 1, isPremium: false, freeLimit: 2 }), {
    used: 1,
    limit: 2,
    remaining: 1,
  });
  assert.deepEqual(buildAiUsageSummary({ used: 5, isPremium: false, freeLimit: 2 }), {
    used: 5,
    limit: 2,
    remaining: 0,
  });
  assert.deepEqual(buildAiUsageSummary({ used: 12, isPremium: true, freeLimit: 2 }), {
    used: 12,
    limit: null,
    remaining: null,
  });
});

test("chat route uses Groq API, refunds quota on failed or empty responses, and bookmarks uses constant", () => {
  const chatRoute = fs.readFileSync(new URL("../../src/app/api/chat/route.ts", import.meta.url), "utf8");
  assert.match(chatRoute, /callGroqChat/);
  assert.match(chatRoute, /resolveGroqConfig/);
  const refundMatches = chatRoute.match(/\bawait\s+refundQuota\s*\(\s*\)/g) ?? [];
  assert.equal(refundMatches.length >= 2, true, "chat route must call refundQuota on both empty reply and catch block");

  const bookmarksPage = fs.readFileSync(
    new URL("../../src/app/(workspace)/bookmarks/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(bookmarksPage, /BOOKMARK_LIMITS\.premium/);
  assert.doesNotMatch(bookmarksPage, /"Upgrade \(30 slots\)"|"Nâng cấp \(30 mục\)"/);
});

test("every internal /api path fetched in client code corresponds to an existing Next.js route", () => {
  const srcRoot = path.resolve(new URL("../../src", import.meta.url).pathname);
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) files.push(full);
    }
  };
  walk(srcRoot);

  const apiPaths = new Set();
  for (const file of files) {
    if (file.includes(`${path.sep}api${path.sep}`)) continue;
    const content = fs.readFileSync(file, "utf8");
    for (const match of content.matchAll(/fetch\(\s*(["'`])(\/api\/[^"'`?]+)/g)) {
      apiPaths.add(match[2]);
    }
  }

  const resolveRouteExists = (dir, segments) => {
    if (segments.length === 0) {
      return fs.existsSync(path.join(dir, "route.ts"));
    }
    const [head, ...tail] = segments;
    if (!head.includes("${")) {
      return resolveRouteExists(path.join(dir, head), tail);
    }
    if (!fs.existsSync(dir)) return false;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith("[") && entry.name.endsWith("]")) {
        if (resolveRouteExists(path.join(dir, entry.name), tail)) return true;
      }
    }
    return false;
  };

  for (const apiPath of apiPaths) {
    const cleanPath = apiPath.replace(/\/+$/, "");
    const segments = cleanPath.slice(1).split("/");
    const exists = resolveRouteExists(path.join(srcRoot, "app"), segments);
    assert.equal(exists, true, `Missing route handler for fetched endpoint: ${apiPath}`);
  }
});
