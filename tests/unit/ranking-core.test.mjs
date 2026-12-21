import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { computeContributionRanking } from "../../src/lib/ranking-core.mjs";
import { classifyApiPolicy } from "../../src/lib/security/rate-limit-core.mjs";

test("computeContributionRanking caps post points at 20, weights materials 10, enriches profiles, and excludes suspended users", () => {
  const posts = [
    ...Array.from({ length: 14 }, () => ({ authorId: "u1", authorName: "An Old Name" })),
    { authorId: "u2", authorName: "Binh" },
    { authorId: "u3", authorName: "Suspended User" },
    { authorId: "", authorName: "Missing UID" },
  ];
  const materials = [
    { authorId: "u1", authorName: "An Old Name" },
    { authorId: "u2", authorName: "Binh" },
    { authorId: "u2", authorName: "Binh" },
  ];
  const profiles = {
    u1: { fullName: "Nguyen Van An", memberId: "000012", rank: "premium", status: "active" },
    u2: { fullName: "Tran Binh", memberId: "000018", rank: "free", status: "active" },
    u3: { fullName: "Suspended User", memberId: "000099", rank: "free", status: "suspended" },
  };

  const rows = computeContributionRanking(posts, materials, profiles, 50);
  assert.equal(rows.length, 2);
  // u1: min(14, 10)*2 + 1*10 = 30
  assert.deepEqual(rows[0], {
    uid: "u1",
    name: "Nguyen Van An",
    memberId: "000012",
    rank: "premium",
    posts: 14,
    materials: 1,
    score: 30,
  });
  // u2: 1*2 + 2*10 = 22
  assert.deepEqual(rows[1], {
    uid: "u2",
    name: "Tran Binh",
    memberId: "000018",
    rank: "free",
    posts: 1,
    materials: 2,
    score: 22,
  });
});

test("rate-limit policy classifies GET /api/ranking under public-read", () => {
  assert.equal(classifyApiPolicy("/api/ranking", "GET").bucket, "public-read");
});

test("groq fallback model is configured and workspace shell limits onSnapshot listeners", () => {
  const groqServer = fs.readFileSync(new URL("../../src/lib/groq/server.ts", import.meta.url), "utf8");
  assert.match(groqServer, /llama-3\.3-70b-versatile/);
  const chatRoute = fs.readFileSync(new URL("../../src/app/api/chat/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(chatRoute, /@google\/genai|gemini-4-hydrogen/);

  const shell = fs.readFileSync(new URL("../../src/components/layout/workspace-shell.tsx", import.meta.url), "utf8");
  const snapshotMatches = shell.match(/\bonSnapshot\s*\(/g) ?? [];
  assert.equal(snapshotMatches.length, 1, "WorkspaceShell should only keep a single realtime onSnapshot listener for notifications");
});
