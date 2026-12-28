export interface RateLimitPolicy {
  bucket: string;
  limit: number;
  windowMs: number;
  penaltyThreshold: number;
  penaltyMs: number;
  maxBodyBytes: number;
}

export interface RateLimitState {
  windowStartedAt: number;
  count: number;
  excessHits: number;
  blockedUntil: number;
  lastSeenAt: number;
  ttlMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  penalized: boolean;
}

export interface SlidingRateLimiter {
  consume(key: string, policy: RateLimitPolicy, now?: number): RateLimitDecision;
  size(): number;
  clear(): void;
}

export declare const GLOBAL_API_BURST_POLICY: RateLimitPolicy;
export declare const USER_API_BURST_POLICY: RateLimitPolicy;
export declare function extractBearerSubjectKey(
  headers: Headers | Record<string, string | undefined>,
): string;
export declare function normalizeIpCandidate(raw: unknown): string;
export declare function isExtractedRealIp(value: unknown): boolean;
export declare function extractClientIpFromHeaders(
  headers: Headers | Record<string, string | undefined>,
  options?: { trustCloudflareProxy?: boolean },
): string;
export declare function isAllowedApiMethod(method: string): boolean;
export declare function classifyApiPolicy(pathname: string, method?: string): RateLimitPolicy;
export declare function evaluateSlidingWindowState(
  existing: Partial<RateLimitState> | null | undefined,
  policy: RateLimitPolicy,
  now?: number,
): { state: RateLimitState; decision: RateLimitDecision };
export declare function createSlidingRateLimiter(options?: { maxEntries?: number }): SlidingRateLimiter;
