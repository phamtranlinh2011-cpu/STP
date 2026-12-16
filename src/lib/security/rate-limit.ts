import { createHash, createHmac } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import {
  GLOBAL_API_BURST_POLICY,
  classifyApiPolicy,
  createSlidingRateLimiter,
  evaluateSlidingWindowState,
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
  const policy = classifyApiPolicy(pathname, method);

  const globalDecision = limiter.consume(`global:${clientIp}`, GLOBAL_API_BURST_POLICY);
  if (!globalDecision.allowed) {
    return { decision: globalDecision, policy: GLOBAL_API_BURST_POLICY };
  }

  const routeDecision = limiter.consume(`${policy.bucket}:${clientIp}`, policy);
  return { decision: routeDecision, policy };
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
