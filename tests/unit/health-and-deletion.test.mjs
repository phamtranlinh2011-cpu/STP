import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { classifyDeletionRequestState } from "../../src/lib/account-deletion.mjs";
import { buildLivenessPayload, evaluateReadinessReport } from "../../src/lib/health-core.mjs";
import { classifyApiPolicy } from "../../src/lib/security/rate-limit-core.mjs";

test("account deletion classification distinguishes active, resubmittable, and unknown statuses", () => {
  assert.deepEqual(classifyDeletionRequestState(false, null), {
    exists: false,
    status: null,
    canSubmit: true,
    category: "none",
  });

  for (const status of ["pending", "reviewing", " Pending "]) {
    const res = classifyDeletionRequestState(true, status);
    assert.equal(res.canSubmit, false);
    assert.equal(res.category, "active_review");
  }

  for (const status of ["approved", "processing"]) {
    const res = classifyDeletionRequestState(true, status);
    assert.equal(res.canSubmit, false);
    assert.equal(res.category, "active_processing");
  }

  for (const status of ["rejected", "failed", "REJECTED"]) {
    const res = classifyDeletionRequestState(true, status);
    assert.equal(res.canSubmit, true);
    assert.equal(res.category, "resubmittable");
  }

  const unknown = classifyDeletionRequestState(true, "archived");
  assert.equal(unknown.canSubmit, false);
  assert.equal(unknown.category, "unknown");
});

test("settings fallback, API route, and firestore.rules handle deletion resubmission safely", () => {
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  const blockMatch = rules.match(/match \/accountDeletionRequests\/\{uid\}\s*\{([\s\S]*?)\n    \}/);
  assert.ok(blockMatch, "accountDeletionRequests rule block must exist");
  assert.match(blockMatch[1], /existing\(\)\.status in \['rejected', 'failed'\]/);
  assert.match(blockMatch[1], /incoming\(\)\.status == 'pending'/);

  const settingsPage = fs.readFileSync(new URL("../../src/app/(workspace)/settings/page.tsx", import.meta.url), "utf8");
  assert.match(settingsPage, /classifyDeletionRequestState/);
  assert.match(settingsPage, /classification\.category === "resubmittable"/);

  const deletionRoute = fs.readFileSync(new URL("../../src/app/api/account/deletion-request/route.ts", import.meta.url), "utf8");
  assert.match(deletionRoute, /classifyDeletionRequestState/);
  assert.match(deletionRoute, /status:\s*409/);

  const adminDeletionApi = fs.readFileSync(new URL("../../src/app/api/admin/deletion-requests/route.ts", import.meta.url), "utf8");
  assert.match(adminDeletionApi, /accountDeletionRequests/);
  assert.match(adminDeletionApi, /super_admin/);

  const adminDeletionPage = fs.readFileSync(new URL("../../src/app/(workspace)/admin/deletion-requests/page.tsx", import.meta.url), "utf8");
  assert.match(adminDeletionPage, /accountDeletionRequests/);

  const adminPage = fs.readFileSync(new URL("../../src/app/(workspace)/admin/page.tsx", import.meta.url), "utf8");
  assert.match(adminPage, /href="\/admin\/deletion-requests"/);
});

test("health liveness and readiness evaluation separates liveness from database connectivity", () => {
  const live = buildLivenessPayload(new Date("2026-12-15T12:00:00.000Z"), 42.8);
  assert.equal(live.status, "ok");
  assert.equal(live.probe, "liveness");
  assert.equal(live.uptimeSeconds, 42);

  const fullOk = evaluateReadinessReport({
    firebaseConfigOk: true,
    firestoreProbe: { ok: true, mode: "admin", latencyMs: 18 },
    hasAdminCredentials: true,
    serverAuthReady: true,
    groqConfigured: true,
    turnstileConfigured: true,
    turnstileRequired: true,
    turnstileSiteKey: "0x4AAA",
  });
  assert.equal(fullOk.status, "ok");
  assert.equal(fullOk.readiness.ready, true);
  assert.equal(fullOk.readiness.mode, "full");
  assert.equal(fullOk.httpStatus, 200);

  // Configured server whose database connection fails must NOT report ok
  const configuredDbDown = evaluateReadinessReport({
    firebaseConfigOk: true,
    firestoreProbe: { ok: false, mode: "admin", latencyMs: 2500, detail: "firestore_admin_timeout" },
    hasAdminCredentials: true,
    serverAuthReady: true,
    groqConfigured: true,
    turnstileConfigured: false,
    turnstileRequired: false,
    turnstileSiteKey: "",
  });
  assert.equal(configuredDbDown.status, "degraded");
  assert.equal(configuredDbDown.readiness.status, "degraded");
  assert.equal(configuredDbDown.readiness.ready, false);
  assert.equal(configuredDbDown.httpStatus, 503);
  assert.equal(configuredDbDown.readiness.checks.firestore.ok, false);
  assert.equal(configuredDbDown.readiness.checks.firebaseAdmin.status, "degraded");

  // Client-fallback mode with reachable Firestore reports degraded server capabilities but ready=true (503 under strict mode)
  const clientFallback = evaluateReadinessReport({
    firebaseConfigOk: true,
    firestoreProbe: { ok: true, mode: "client-rest", latencyMs: 45 },
    hasAdminCredentials: false,
    serverAuthReady: false,
    groqConfigured: false,
    turnstileConfigured: false,
    turnstileRequired: false,
    turnstileSiteKey: "",
  });
  assert.equal(clientFallback.status, "degraded");
  assert.equal(clientFallback.readiness.ready, true);
  assert.equal(clientFallback.readiness.mode, "client-fallback");
  assert.equal(clientFallback.httpStatus, 200);

  const strictClientFallback = evaluateReadinessReport({
    firebaseConfigOk: true,
    firestoreProbe: { ok: true, mode: "client-rest", latencyMs: 45 },
    hasAdminCredentials: false,
    serverAuthReady: false,
    groqConfigured: false,
    turnstileConfigured: false,
    turnstileRequired: false,
    turnstileSiteKey: "",
    strict: true,
  });
  assert.equal(strictClientFallback.readiness.ready, false);
  assert.equal(strictClientFallback.httpStatus, 503);

  assert.equal(classifyApiPolicy("/api/health", "GET").bucket, "public-read");
  assert.equal(classifyApiPolicy("/api/health/live", "GET").bucket, "public-read");
  assert.equal(classifyApiPolicy("/api/health/ready", "GET").bucket, "public-read");
});
