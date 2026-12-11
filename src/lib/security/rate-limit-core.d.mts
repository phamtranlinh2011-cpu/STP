export interface RateLimitPolicy {
  bucket: string;
  limit: number;
  windowMs: number;
  penaltyThreshold: number;
  penaltyMs: number;
  maxBodyBytes: number;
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
export declare function extractClientIpFromHeaders(
  headers: Headers | Record<string, string | undefined>,
): string;
export declare function isAllowedApiMethod(method: string): boolean;
export declare function classifyApiPolicy(pathname: string, method?: string): RateLimitPolicy;
export declare function createSlidingRateLimiter(options?: { maxEntries?: number }): SlidingRateLimiter;
