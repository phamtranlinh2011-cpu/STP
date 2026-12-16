export function buildLivenessPayload(now = new Date(), uptimeSeconds = null) {
  return {
    status: "ok",
    probe: "liveness",
    service: "stp-web",
    ...(typeof uptimeSeconds === "number" && Number.isFinite(uptimeSeconds)
      ? { uptimeSeconds: Math.max(0, Math.floor(uptimeSeconds)) }
      : {}),
    timestamp: now instanceof Date ? now.toISOString() : new Date(now).toISOString(),
  };
}

export function evaluateReadinessReport(input) {
  const firebaseConfigOk = Boolean(input?.firebaseConfigOk);
  const hasAdminCredentials = Boolean(input?.hasAdminCredentials);
  const serverAuthReady = Boolean(input?.serverAuthReady);
  const geminiConfigured = Boolean(input?.geminiConfigured);
  const turnstileConfigured = Boolean(input?.turnstileConfigured);
  const turnstileRequired = Boolean(input?.turnstileRequired);
  const turnstileSiteKey = typeof input?.turnstileSiteKey === "string" ? input.turnstileSiteKey.trim() : "";
  const strict = Boolean(input?.strict);

  const rawProbe = input?.firestoreProbe && typeof input.firestoreProbe === "object"
    ? input.firestoreProbe
    : { ok: false, mode: "none", latencyMs: null, detail: "firestore_probe_missing" };

  const firestoreOk = Boolean(firebaseConfigOk && rawProbe.ok);
  const firestoreMode = typeof rawProbe.mode === "string" ? rawProbe.mode : "none";
  const latencyMs = typeof rawProbe.latencyMs === "number" && Number.isFinite(rawProbe.latencyMs)
    ? Math.max(0, Math.round(rawProbe.latencyMs))
    : null;

  const adminProbeFailed = hasAdminCredentials && !firestoreOk;
  const firebaseAdminCheck = !hasAdminCredentials
    ? { ok: true, configured: false, status: "unconfigured" }
    : adminProbeFailed
      ? { ok: false, configured: true, status: "degraded", detail: "admin_firestore_unreachable" }
      : { ok: true, configured: true, status: "ok" };

  const serverAuthCheck = !hasAdminCredentials
    ? { ok: true, configured: false, status: "unconfigured" }
    : serverAuthReady
      ? { ok: true, configured: true, status: "ok" }
      : { ok: false, configured: true, status: "degraded", detail: "identifier_hash_secret_incomplete" };

  const geminiCheck = geminiConfigured
    ? { ok: true, configured: true, status: "ok" }
    : { ok: true, configured: false, status: "unconfigured" };

  const turnstileCheck = turnstileConfigured
    ? { ok: true, configured: true, required: turnstileRequired, status: "ok" }
    : { ok: !turnstileRequired, configured: false, required: turnstileRequired, status: turnstileRequired ? "degraded" : "unconfigured" };

  const coreReady = Boolean(
    firebaseConfigOk
      && firestoreOk
      && (!hasAdminCredentials || serverAuthReady)
      && (!turnstileRequired || turnstileConfigured),
  );
  const fullServerReady = Boolean(coreReady && hasAdminCredentials && serverAuthReady && geminiConfigured);
  const overallStatus = fullServerReady ? "ok" : "degraded";
  const ready = strict ? fullServerReady : coreReady;
  const mode = !coreReady
    ? "unavailable"
    : fullServerReady
      ? "full"
      : hasAdminCredentials
        ? "partial"
        : "client-fallback";

  const degradedReasons = [];
  if (!firebaseConfigOk) degradedReasons.push("firebase_config_invalid");
  if (!firestoreOk) degradedReasons.push(rawProbe.detail || "firestore_unreachable");
  if (!hasAdminCredentials) degradedReasons.push("firebase_admin_unconfigured");
  else if (!serverAuthReady) degradedReasons.push("server_auth_incomplete");
  if (!geminiConfigured) degradedReasons.push("gemini_unconfigured");
  if (turnstileRequired && !turnstileConfigured) degradedReasons.push("turnstile_required_but_unconfigured");

  return {
    status: overallStatus,
    probe: "readiness",
    service: "stp-web",
    timestamp: new Date(input?.now ?? Date.now()).toISOString(),
    liveness: {
      status: "ok",
    },
    readiness: {
      status: overallStatus,
      ready,
      mode,
      degradedReasons,
      checks: {
        firebaseConfig: {
          ok: firebaseConfigOk,
          status: firebaseConfigOk ? "ok" : "degraded",
        },
        firestore: {
          ok: firestoreOk,
          status: firestoreOk ? "ok" : "degraded",
          mode: firestoreMode,
          latencyMs,
          ...(rawProbe.detail && !firestoreOk ? { detail: String(rawProbe.detail) } : {}),
        },
        firebaseAdmin: firebaseAdminCheck,
        serverAuth: serverAuthCheck,
        gemini: geminiCheck,
        turnstile: turnstileCheck,
      },
    },
    configuration: {
      firebaseAdmin: hasAdminCredentials,
      serverAuthReady,
      gemini: geminiConfigured,
      turnstile: turnstileConfigured,
      turnstileRequired,
      turnstileSiteKey,
    },
    httpStatus: ready ? 200 : 503,
  };
}
