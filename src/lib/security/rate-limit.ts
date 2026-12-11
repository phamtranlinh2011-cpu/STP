import {
  GLOBAL_API_BURST_POLICY,
  classifyApiPolicy,
  createSlidingRateLimiter,
  extractClientIpFromHeaders,
  type RateLimitDecision,
  type RateLimitPolicy,
  type SlidingRateLimiter,
} from "./rate-limit-core.mjs";

const globalRateLimitHost = globalThis as typeof globalThis & {
  __stpRateLimiter?: SlidingRateLimiter;
};

export function getSharedRateLimiter(): SlidingRateLimiter {
  if (!globalRateLimitHost.__stpRateLimiter) {
    globalRateLimitHost.__stpRateLimiter = createSlidingRateLimiter({ maxEntries: 10_000 });
  }
  return globalRateLimitHost.__stpRateLimiter;
}

export function checkEdgeApiRateLimit(
  headers: Headers,
  pathname: string,
  method: string,
): { decision: RateLimitDecision; policy: RateLimitPolicy } {
  const limiter = getSharedRateLimiter();
  const clientIp = extractClientIpFromHeaders(headers);
  const policy = classifyApiPolicy(pathname, method);

  const globalDecision = limiter.consume(`global:${clientIp}`, GLOBAL_API_BURST_POLICY);
  if (!globalDecision.allowed) {
    return { decision: globalDecision, policy: GLOBAL_API_BURST_POLICY };
  }

  const routeDecision = limiter.consume(`${policy.bucket}:${clientIp}`, policy);
  return { decision: routeDecision, policy };
}

export function enforceUserRateLimit(
  uid: string,
  action: string,
  options: { limit: number; windowMs: number; penaltyThreshold?: number; penaltyMs?: number },
): RateLimitDecision {
  const limiter = getSharedRateLimiter();
  return limiter.consume(`user:${action}:${uid}`, {
    bucket: `user-${action}`,
    limit: options.limit,
    windowMs: options.windowMs,
    penaltyThreshold: options.penaltyThreshold ?? Math.max(4, Math.ceil(options.limit / 2)),
    penaltyMs: options.penaltyMs ?? Math.max(options.windowMs, 180_000),
    maxBodyBytes: 32_768,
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

export { extractClientIpFromHeaders, classifyApiPolicy };
