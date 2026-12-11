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

function normalizeIpCandidate(raw) {
  const first = String(raw || "").split(",")[0]?.trim() || "";
  if (!first || first.length > 64) return "";
  // Strip optional IPv4 :port suffix (keep IPv6 addresses intact).
  const candidate = first.includes(".") && first.includes(":")
    ? first.replace(/:\d{1,5}$/, "")
    : first;
  if (!/^[0-9a-fA-F:.]+$/.test(candidate)) return "";
  return candidate.toLowerCase();
}

export function extractClientIpFromHeaders(headers) {
  const ipCandidates = [
    readHeader(headers, "cf-connecting-ip"),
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
    || normalizedPath === "/api/profile/update"
    || normalizedPath === "/api/bookmarks"
    || normalizedPath.startsWith("/api/drl/")
  ) {
    return {
      bucket: "write",
      limit: 35,
      windowMs: 60_000,
      penaltyThreshold: 10,
      penaltyMs: 180_000,
      maxBodyBytes: 16_384,
    };
  }

  if (
    upperMethod === "GET"
    && (
      normalizedPath === "/api/public-stats"
      || normalizedPath === "/api/health"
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
  limit: 120,
  windowMs: 60_000,
  penaltyThreshold: 25,
  penaltyMs: 300_000,
  maxBodyBytes: 4_718_592,
};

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
    const limit = Math.max(1, Number(policy.limit) || 1);
    const windowMs = Math.max(1_000, Number(policy.windowMs) || 60_000);
    const penaltyThreshold = Math.max(1, Number(policy.penaltyThreshold) || 10);
    const penaltyMs = Math.max(windowMs, Number(policy.penaltyMs) || 180_000);
    const ttlMs = Math.max(windowMs * 2, penaltyMs * 2);

    const existing = store.get(key);
    if (!existing && store.size >= maxEntries) {
      prune(now);
    }

    let state = existing;
    if (!state) {
      state = {
        windowStartedAt: now,
        count: 0,
        excessHits: 0,
        blockedUntil: 0,
        lastSeenAt: now,
        ttlMs,
      };
    } else {
      // Refresh LRU insertion order.
      store.delete(key);
      state.lastSeenAt = now;
      state.ttlMs = Math.max(state.ttlMs, ttlMs);
    }

    if (state.blockedUntil > now) {
      store.set(key, state);
      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((state.blockedUntil - now) / 1000)),
        penalized: true,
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
        store.set(key, state);
        return {
          allowed: false,
          limit,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil(penaltyMs / 1000)),
          penalized: true,
        };
      }
      store.set(key, state);
      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((state.windowStartedAt + windowMs - now) / 1000)),
        penalized: false,
      };
    }

    state.count += 1;
    store.set(key, state);
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - state.count),
      retryAfterSeconds: 0,
      penalized: false,
    };
  }

  return {
    consume,
    size: () => store.size,
    clear: () => store.clear(),
  };
}
