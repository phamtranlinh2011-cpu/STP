export function normalizeTurnstileHostname(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw || raw.length > 255 || /\s/.test(raw) || raw.includes("*")) {
    return "";
  }
  try {
    const parsed = raw.includes("://") ? new URL(raw) : new URL(`https://${raw}`);
    return parsed.hostname.toLowerCase();
  } catch {
    return "";
  }
}

const LOCAL_DEV_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function getAllowedTurnstileHostnames(env = {}) {
  const isProd = env.NODE_ENV === "production";
  const allowed = new Set(["tdtu-phi.vercel.app"]);

  if (!isProd) {
    for (const host of LOCAL_DEV_HOSTNAMES) {
      allowed.add(host);
    }
  }

  const candidateValues = [
    env.NEXT_PUBLIC_APP_URL,
    env.APP_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
    env.VERCEL_URL,
    ...String(env.TURNSTILE_ALLOWED_HOSTNAMES || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  ];

  for (const candidate of candidateValues) {
    const normalized = normalizeTurnstileHostname(candidate);
    if (!normalized) continue;
    if (isProd && LOCAL_DEV_HOSTNAMES.has(normalized)) continue;
    allowed.add(normalized);
  }

  return Array.from(allowed);
}

export function validateTurnstileVerifyResult(result, options = {}) {
  const errorCodes = Array.isArray(result?.["error-codes"])
    ? result["error-codes"].filter((code) => typeof code === "string")
    : [];

  if (!result || result.success !== true) {
    return {
      ok: false,
      reason: "verification_failed",
      hostname: "",
      action: "",
      errorCodes,
    };
  }

  const hostname = normalizeTurnstileHostname(result.hostname);
  const allowedSource = Array.isArray(options.allowedHostnames)
    ? options.allowedHostnames
    : getAllowedTurnstileHostnames(options.env || {});
  const allowedSet = new Set(
    allowedSource.map((item) => normalizeTurnstileHostname(item)).filter(Boolean),
  );

  if (!hostname || !allowedSet.has(hostname)) {
    return {
      ok: false,
      reason: "hostname_mismatch",
      hostname,
      action: typeof result.action === "string" ? result.action.trim() : "",
      errorCodes,
    };
  }

  const action = typeof result.action === "string" ? result.action.trim() : "";
  const expectedAction = typeof options.expectedAction === "string" ? options.expectedAction.trim() : "";
  if (expectedAction && action !== expectedAction) {
    return {
      ok: false,
      reason: "action_mismatch",
      hostname,
      action,
      errorCodes,
    };
  }

  return {
    ok: true,
    reason: "ok",
    hostname,
    action,
    errorCodes,
  };
}

export function isTurnstileRequiredOnRegisterCore(env = {}) {
  if (String(env.TURNSTILE_ENFORCE || "").trim().toLowerCase() === "true") {
    return true;
  }
  const siteKey = String(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
  const secretKey = String(env.TURNSTILE_SECRET_KEY || "").trim();
  return Boolean(siteKey || secretKey);
}
