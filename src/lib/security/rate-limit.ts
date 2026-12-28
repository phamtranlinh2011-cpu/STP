import { createHash, createHmac } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import {
  GLOBAL_API_BURST_POLICY,
  USER_API_BURST_POLICY,
  classifyApiPolicy,
  createSlidingRateLimiter,
  evaluateSlidingWindowState,
  extractBearerSubjectKey,
  extractClientIpFromHeaders as extractClientIpCore,
  isExtractedRealIp,
  type RateLimitDecision,
  type RateLimitPolicy,
  type SlidingRateLimiter,
} from "./rate-limit-core.mjs";

const globalRateLimitHost = globalThis as typeof globalThis & {
  __stpRateLimiter?: SlidingRateLimiter;
};

function getTrustCloudflareProxy(): boolean {
  return process.env.TRUST_CLOUDFLARE_PROXY === "true";
}

function getSharedKvConfig(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").trim().replace(/\/+$/, "");
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "").trim();
  if (!url || !token || !url.startsWith("https://")) return null;
  return { url, token };
}

async function consumeUpstashFixedWindow(
  kv: { url: string; token: string },
  key: string,
  policy: RateLimitPolicy,
  now = Date.now(),
): Promise<RateLimitDecision | null> {
  const windowSec = Math.max(1, Math.ceil(policy.windowMs / 1000));
  const windowBucket = Math.floor(now / policy.windowMs);
  const redisKey = `stp:rl:${policy.bucket}:${key}:${windowBucket}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch(`${kv.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kv.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["EXPIRE", redisKey, windowSec + 5],
      ]),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data?.[0]?.result);
    if (!Number.isFinite(count) || count <= 0) return null;
    if (count > policy.limit) {
      const remainingMs = policy.windowMs - (now % policy.windowMs);
      return {
        allowed: false,
        limit: policy.limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
        penalized: count > policy.limit + policy.penaltyThreshold,
      };
    }
    return {
      allowed: true,
      limit: policy.limit,
      remaining: Math.max(0, policy.limit - count),
      retryAfterSeconds: 0,
      penalized: false,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function extractClientIpFromHeaders(
  headers: Headers | Record<string, string | undefined>,
): string {
  return extractClientIpCore(headers, {
    trustCloudflareProxy: getTrustCloudflareProxy(),
  });
}

export function getEdgeBurstLimiter(): SlidingRateLimiter {
  if (!globalRateLimitHost.__stpRateLimiter) {
    globalRateLimitHost.__stpRateLimiter = createSlidingRateLimiter({ maxEntries: 10_000 });
  }
  return globalRateLimitHost.__stpRateLimiter;
}

// Fast L1 in-memory burst shield for Edge/Proxy middleware.
// Security-critical quotas and per-user action limits are enforced via Firestore transactions below.
export function checkEdgeApiRateLimit(
  headers: Headers,
  pathname: string,
  method: string,
): { decision: RateLimitDecision; policy: RateLimitPolicy } {
  const limiter = getEdgeBurstLimiter();
  const clientIp = extractClientIpFromHeaders(headers);
  const subjectKey = extractBearerSubjectKey(headers);
  const policy = classifyApiPolicy(pathname, method);

  const globalDecision = limiter.consume(`global:${clientIp}`, GLOBAL_API_BURST_POLICY);
  if (!globalDecision.allowed) {
    return { decision: globalDecision, policy: GLOBAL_API_BURST_POLICY };
  }

  if (subjectKey) {
    const userGlobal = limiter.consume(`user-global:${subjectKey}`, USER_API_BURST_POLICY);
    if (!userGlobal.allowed) {
      return { decision: userGlobal, policy: USER_API_BURST_POLICY };
    }
  }

  const routeScope = subjectKey || clientIp;
  const routeDecision = limiter.consume(`${policy.bucket}:${routeScope}`, policy);
  return { decision: routeDecision, policy };
}

export async function checkEdgeApiRateLimitAsync(
  headers: Headers,
  pathname: string,
  method: string,
): Promise<{ decision: RateLimitDecision; policy: RateLimitPolicy }> {
  const kv = getSharedKvConfig();
  if (!kv) {
    return checkEdgeApiRateLimit(headers, pathname, method);
  }

  const clientIp = extractClientIpFromHeaders(headers);
  const subjectKey = extractBearerSubjectKey(headers);
  const policy = classifyApiPolicy(pathname, method);
  const routeScope = subjectKey || clientIp;
  const checks: Array<Promise<{ decision: RateLimitDecision | null; policy: RateLimitPolicy }>> = [
    consumeUpstashFixedWindow(kv, `ip:${clientIp}`, GLOBAL_API_BURST_POLICY).then((decision) => ({
      decision,
      policy: GLOBAL_API_BURST_POLICY,
    })),
    consumeUpstashFixedWindow(kv, routeScope, policy).then((decision) => ({
      decision,
      policy,
    })),
  ];
  if (subjectKey) {
    checks.push(
      consumeUpstashFixedWindow(kv, subjectKey, USER_API_BURST_POLICY).then((decision) => ({
        decision,
        policy: USER_API_BURST_POLICY,
      })),
    );
  }

  const results = await Promise.all(checks);
  if (results.some((entry) => entry.decision === null)) {
    return checkEdgeApiRateLimit(headers, pathname, method);
  }
  const blocked = results.find((entry) => entry.decision && !entry.decision.allowed);
  if (blocked && blocked.decision) {
    return { decision: blocked.decision, policy: blocked.policy };
  }
  const routeResult = results[1];
  return { decision: routeResult.decision!, policy: routeResult.policy };
}

function hashRateLimitKey(rawKey: string): string {
  const secret = process.env.IDENTIFIER_HASH_SECRET;
  if (secret && secret.length >= 32) {
    return createHmac("sha256", secret).update(rawKey).digest("hex");
  }
  return createHash("sha256").update(rawKey).digest("hex");
}

export async function enforceSharedRateLimit(
  db: Firestore,
  key: string,
  policy: RateLimitPolicy,
  now = Date.now(),
): Promise<RateLimitDecision> {
  const docId = hashRateLimitKey(`${policy.bucket}:${key}`);
  const ref = db.collection("rateLimits").doc(docId);

  return db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const existing = snap.exists ? (snap.data() as Record<string, unknown>) : null;
    const { state, decision } = evaluateSlidingWindowState(existing, policy, now);

    transaction.set(ref, {
      bucket: policy.bucket,
      windowStartedAt: state.windowStartedAt,
      count: state.count,
      excessHits: state.excessHits,
      blockedUntil: state.blockedUntil,
      lastSeenAt: state.lastSeenAt,
      ttlMs: state.ttlMs,
      expiresAt: new Date(now + state.ttlMs),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return decision;
  });
}

export async function enforceSharedUserRateLimit(
  db: Firestore,
  uid: string,
  action: string,
  options: { limit: number; windowMs: number; penaltyThreshold?: number; penaltyMs?: number },
): Promise<RateLimitDecision> {
  return enforceSharedRateLimit(db, `user:${action}:${uid}`, {
    bucket: `user-${action}`,
    limit: options.limit,
    windowMs: options.windowMs,
    penaltyThreshold: options.penaltyThreshold ?? Math.max(4, Math.ceil(options.limit / 2)),
    penaltyMs: options.penaltyMs ?? Math.max(options.windowMs, 180_000),
    maxBodyBytes: 32_768,
  });
}

export async function enforceSharedIpRateLimit(
  db: Firestore,
  ip: string,
  action: string,
  options: { limit: number; windowMs: number; penaltyThreshold?: number; penaltyMs?: number },
): Promise<RateLimitDecision> {
  return enforceSharedRateLimit(db, `ip:${action}:${ip}`, {
    bucket: `ip-${action}`,
    limit: options.limit,
    windowMs: options.windowMs,
    penaltyThreshold: options.penaltyThreshold ?? Math.max(4, Math.ceil(options.limit / 2)),
    penaltyMs: options.penaltyMs ?? Math.max(options.windowMs, 300_000),
    maxBodyBytes: 16_384,
  });
}

export function rateLimitHeaders(decision: RateLimitDecision): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(decision.limit),
    "X-RateLimit-Remaining": String(decision.remaining),
  };
  if (!decision.allowed) {
    headers["Retry-After"] = String(decision.retryAfterSeconds);
  }
  return headers;
}

export { classifyApiPolicy, isExtractedRealIp };
