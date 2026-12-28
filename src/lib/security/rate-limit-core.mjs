const ALLOWED_API_METHODS = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

function fnv1aHash(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function readHeader(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    return headers.get(name) || "";
  }
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower && typeof value === "string") {
      return value;
    }
  }
  return "";
}

function isValidIpv4(value) {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return false;
    const num = Number(part);
    return num >= 0 && num <= 255;
  });
}

function isValidIpv6(value) {
  if (!value.includes(":")) return false;
  if (value.includes(":::")) return false;
  const halves = value.split("::");
  if (halves.length > 2) return false;

  const parseGroups = (segment) => {
    if (!segment) return [];
    const groups = segment.split(":");
    return groups;
  };

  if (halves.length === 2) {
    const left = parseGroups(halves[0]);
    const right = parseGroups(halves[1]);
    if (left.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return false;
    // Allow embedded IPv4 suffix in the last group of IPv6 (e.g. ::ffff:192.0.2.1).
    const rightValid = right.every((group, idx) =>
      idx === right.length - 1 && group.includes(".")
        ? isValidIpv4(group)
        : /^[0-9a-f]{1,4}$/i.test(group),
    );
    if (!rightValid) return false;
    const totalGroups =
      left.length +
      right.reduce((sum, g) => sum + (g.includes(".") ? 2 : 1), 0);
    return totalGroups <= 7;
  }

  const groups = value.split(":");
  const validGroups = groups.every((group, idx) =>
    idx === groups.length - 1 && group.includes(".")
      ? isValidIpv4(group)
      : /^[0-9a-f]{1,4}$/i.test(group),
  );
  if (!validGroups) return false;
  const totalGroups = groups.reduce((sum, g) => sum + (g.includes(".") ? 2 : 1), 0);
  return totalGroups === 8;
}

export function normalizeIpCandidate(raw) {
  let first = String(raw || "").split(",")[0]?.trim() || "";
  if (!first || first.length > 64) return "";

  if (first.startsWith("[")) {
    const bracketEnd = first.indexOf("]");
    if (bracketEnd <= 1) return "";
    const afterBracket = first.slice(bracketEnd + 1);
    if (afterBracket && !/^:\d{1,5}$/.test(afterBracket)) return "";
    first = first.slice(1, bracketEnd);
  } else if (first.includes(".") && first.includes(":") && !first.includes("::")) {
    // Strip optional IPv4 :port suffix while keeping pure IPv6 intact.
    first = first.replace(/:\d{1,5}$/, "");
  }

  const candidate = first.toLowerCase();
  if (isValidIpv4(candidate) || isValidIpv6(candidate)) {
    return candidate;
  }
  return "";
}

export function isExtractedRealIp(value) {
  return typeof value === "string" && value.length > 0 && !value.startsWith("ua:");
}

export function extractClientIpFromHeaders(headers, options = {}) {
  const trustCloudflareProxy = options?.trustCloudflareProxy === true;

  // Vercel overwrites x-vercel-forwarded-for and x-forwarded-for at the edge;
  // cf-connecting-ip is only trusted when explicitly sitting behind a Cloudflare proxy.
  const ipCandidates = trustCloudflareProxy
    ? [
        readHeader(headers, "cf-connecting-ip"),
        readHeader(headers, "x-vercel-forwarded-for"),
        readHeader(headers, "x-real-ip"),
        readHeader(headers, "x-forwarded-for"),
      ]
    : [
        readHeader(headers, "x-vercel-forwarded-for"),
        readHeader(headers, "x-real-ip"),
        readHeader(headers, "x-forwarded-for"),
      ];

  for (const candidate of ipCandidates) {
    const normalized = normalizeIpCandidate(candidate);
    if (normalized) {
      return normalized;
    }
  }

  const ua = readHeader(headers, "user-agent").slice(0, 160);
  const lang = readHeader(headers, "accept-language").slice(0, 64);
  return `ua:${fnv1aHash(`${ua}|${lang}`)}`;
}

export function isAllowedApiMethod(method) {
  return ALLOWED_API_METHODS.has(String(method || "").toUpperCase());
}

export function classifyApiPolicy(pathname, method = "GET") {
  const normalizedPath = String(pathname || "/api");
  const upperMethod = String(method || "GET").toUpperCase();

  if (normalizedPath.startsWith("/api/auth/") || normalizedPath === "/api/register") {
    return {
      bucket: "auth",
      limit: 12,
      windowMs: 60_000,
      penaltyThreshold: 5,
      penaltyMs: 300_000,
      maxBodyBytes: 16_384,
    };
  }

  if (normalizedPath === "/api/account/redeem") {
    return {
      bucket: "redeem",
      limit: 6,
      windowMs: 60_000,
      penaltyThreshold: 3,
      penaltyMs: 900_000,
      maxBodyBytes: 2_048,
    };
  }

  if (normalizedPath === "/api/chat") {
    return {
      bucket: "ai",
      limit: 10,
      windowMs: 60_000,
      penaltyThreshold: 5,
      penaltyMs: 300_000,
      maxBodyBytes: 49_152,
    };
  }

  if (normalizedPath === "/api/media/upload") {
    return {
      bucket: "media-upload",
      limit: 12,
      windowMs: 60_000,
      penaltyThreshold: 5,
      penaltyMs: 300_000,
      maxBodyBytes: 4_718_592,
    };
  }

  if (normalizedPath === "/api/media/sign") {
    return {
      bucket: "media-sign",
      limit: 40,
      windowMs: 60_000,
      penaltyThreshold: 10,
      penaltyMs: 180_000,
      maxBodyBytes: 16_384,
    };
  }

  if (normalizedPath === "/api/search") {
    return {
      bucket: "search",
      limit: 25,
      windowMs: 60_000,
      penaltyThreshold: 8,
      penaltyMs: 180_000,
      maxBodyBytes: 8_192,
    };
  }

  if (normalizedPath.startsWith("/api/admin/") || normalizedPath === "/api/search/index") {
    return {
      bucket: "admin",
      limit: 45,
      windowMs: 60_000,
      penaltyThreshold: 10,
      penaltyMs: 180_000,
      maxBodyBytes: 32_768,
    };
  }

  if (
    normalizedPath.startsWith("/api/forum/")
    || normalizedPath.startsWith("/api/social/")
    || normalizedPath.startsWith("/api/account/")
    || normalizedPath.startsWith("/api/tools/")
    || normalizedPath === "/api/profile/update"
    || normalizedPath === "/api/bookmarks"
    || normalizedPath === "/api/reports"
    || normalizedPath.startsWith("/api/drl/")
  ) {
    return {
      bucket: "write",
      limit: 35,
      windowMs: 60_000,
      penaltyThreshold: 10,
      penaltyMs: 180_000,
      maxBodyBytes: normalizedPath === "/api/forum/post" ? 32_768 : 16_384,
    };
  }

  if (
    upperMethod === "GET"
    && (
      normalizedPath === "/api/public-stats"
      || normalizedPath === "/api/ranking"
      || normalizedPath === "/api/health"
      || normalizedPath === "/api/health/live"
      || normalizedPath === "/api/health/ready"
      || normalizedPath.startsWith("/api/profile/")
    )
  ) {
    return {
      bucket: "public-read",
      limit: 60,
      windowMs: 60_000,
      penaltyThreshold: 20,
      penaltyMs: 120_000,
      maxBodyBytes: 8_192,
    };
  }

  return {
    bucket: "api-default",
    limit: 45,
    windowMs: 60_000,
    penaltyThreshold: 12,
    penaltyMs: 180_000,
    maxBodyBytes: 32_768,
  };
}

export const GLOBAL_API_BURST_POLICY = {
  bucket: "global-api",
  limit: 300,
  windowMs: 60_000,
  penaltyThreshold: 40,
  penaltyMs: 300_000,
  maxBodyBytes: 4_718_592,
};

export const USER_API_BURST_POLICY = {
  bucket: "user-api",
  limit: 120,
  windowMs: 60_000,
  penaltyThreshold: 25,
  penaltyMs: 180_000,
  maxBodyBytes: 4_718_592,
};

// Best-effort unverified JWT `sub` extraction strictly for rate-limit bucketing.
// Never use this value for authentication or authorization.
export function extractBearerSubjectKey(headers) {
  const authHeader = readHeader(headers, "authorization");
  if (!authHeader.startsWith("Bearer ")) return "";
  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1] || parts[1].length > 4096) return "";
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = typeof atob === "function"
      ? atob(padded)
      : Buffer.from(padded, "base64").toString("utf8");
    const payload = JSON.parse(decoded);
    const sub = typeof payload?.sub === "string" ? payload.sub.trim() : "";
    if (!sub || sub.length > 128) return "";
    return `sub:${fnv1aHash(sub)}`;
  } catch {
    return "";
  }
}

export function evaluateSlidingWindowState(existing, policy, now = Date.now()) {
  const limit = Math.max(1, Number(policy.limit) || 1);
  const windowMs = Math.max(1_000, Number(policy.windowMs) || 60_000);
  const penaltyThreshold = Math.max(1, Number(policy.penaltyThreshold) || 10);
  const penaltyMs = Math.max(windowMs, Number(policy.penaltyMs) || 180_000);
  const ttlMs = Math.max(windowMs * 2, penaltyMs * 2);

  const state = existing && typeof existing === "object"
    ? {
        windowStartedAt: Number(existing.windowStartedAt) || now,
        count: Math.max(0, Number(existing.count) || 0),
        excessHits: Math.max(0, Number(existing.excessHits) || 0),
        blockedUntil: Math.max(0, Number(existing.blockedUntil) || 0),
        lastSeenAt: now,
        ttlMs: Math.max(Number(existing.ttlMs) || 0, ttlMs),
      }
    : {
        windowStartedAt: now,
        count: 0,
        excessHits: 0,
        blockedUntil: 0,
        lastSeenAt: now,
        ttlMs,
      };

  if (state.blockedUntil > now) {
    return {
      state,
      decision: {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((state.blockedUntil - now) / 1000)),
        penalized: true,
      },
    };
  }

  if (state.blockedUntil > 0 && state.blockedUntil <= now) {
    state.blockedUntil = 0;
    state.excessHits = 0;
    state.windowStartedAt = now;
    state.count = 0;
  }

  if (now - state.windowStartedAt >= windowMs) {
    state.windowStartedAt = now;
    state.count = 0;
    state.excessHits = 0;
  }

  if (state.count >= limit) {
    state.excessHits += 1;
    if (state.excessHits >= penaltyThreshold) {
      state.blockedUntil = now + penaltyMs;
      return {
        state,
        decision: {
          allowed: false,
          limit,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil(penaltyMs / 1000)),
          penalized: true,
        },
      };
    }
    return {
      state,
      decision: {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((state.windowStartedAt + windowMs - now) / 1000)),
        penalized: false,
      },
    };
  }

  state.count += 1;
  return {
    state,
    decision: {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - state.count),
      retryAfterSeconds: 0,
      penalized: false,
    },
  };
}

export function createSlidingRateLimiter(options = {}) {
  const maxEntries = Math.max(100, Number(options.maxEntries) || 10_000);
  const store = new Map();

  function prune(now) {
    for (const [entryKey, entry] of store) {
      const inactiveTooLong = now - entry.lastSeenAt > entry.ttlMs;
      const penaltyExpired = entry.blockedUntil > 0 && entry.blockedUntil <= now;
      if (inactiveTooLong && (!entry.blockedUntil || penaltyExpired)) {
        store.delete(entryKey);
      }
    }
    while (store.size >= maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  }

  function consume(key, policy, now = Date.now()) {
    const existing = store.get(key);
    if (!existing && store.size >= maxEntries) {
      prune(now);
    } else if (existing) {
      // Refresh LRU insertion order.
      store.delete(key);
    }

    const { state, decision } = evaluateSlidingWindowState(existing, policy, now);
    store.set(key, state);
    return decision;
  }

  return {
    consume,
    size: () => store.size,
    clear: () => store.clear(),
  };
}
