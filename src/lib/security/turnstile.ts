import { isExtractedRealIp } from "./rate-limit-core.mjs";
import {
  getAllowedTurnstileHostnames,
  validateTurnstileVerifyResult,
} from "./turnstile-core.mjs";

const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function getTurnstileSiteKey(): string {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";
}

export function getTurnstileSecretKey(): string {
  return process.env.TURNSTILE_SECRET_KEY?.trim() || "";
}

export function isTurnstileConfigured(): boolean {
  return Boolean(getTurnstileSiteKey() && getTurnstileSecretKey());
}

export function isTurnstileRequiredOnRegister(): boolean {
  return (
    process.env.NODE_ENV === "production"
    || process.env.TURNSTILE_ENFORCE === "true"
    || Boolean(getTurnstileSiteKey() || getTurnstileSecretKey())
  );
}

export type TurnstileServerVerification =
  | { ok: true; hostname: string }
  | { ok: false; status: number; reason: string; message: string };

export async function verifyTurnstileToken(params: {
  token: unknown;
  remoteIp?: string;
  expectedAction?: string;
}): Promise<TurnstileServerVerification> {
  const secret = getTurnstileSecretKey();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      reason: "not_configured",
      message: "Hệ thống xác minh chống bot chưa được cấu hình trên máy chủ.",
    };
  }

  const token = typeof params.token === "string" ? params.token.trim() : "";
  if (!token || token.length > 2048 || /\s/.test(token)) {
    return {
      ok: false,
      status: 400,
      reason: "missing_token",
      message: "Vui lòng hoàn tất xác minh Cloudflare Turnstile.",
    };
  }

  const form = new URLSearchParams();
  form.set("secret", secret);
  form.set("response", token);
  if (params.remoteIp && isExtractedRealIp(params.remoteIp)) {
    form.set("remoteip", params.remoteIp);
  }

  let verifyPayload: Record<string, unknown> | null = null;
  try {
    const response = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: 502,
        reason: "siteverify_http_error",
        message: "Không thể xác minh Cloudflare Turnstile lúc này. Vui lòng thử lại.",
      };
    }
    verifyPayload = (await response.json()) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      status: 502,
      reason: "siteverify_unavailable",
      message: "Không thể kết nối dịch vụ xác minh Cloudflare Turnstile. Vui lòng thử lại.",
    };
  }

  const allowedHostnames = getAllowedTurnstileHostnames(process.env);
  const outcome = validateTurnstileVerifyResult(verifyPayload, {
    allowedHostnames,
    expectedAction: params.expectedAction || "register",
    env: process.env,
  });

  if (!outcome.ok) {
    return {
      ok: false,
      status: 403,
      reason: outcome.reason,
      message:
        outcome.reason === "hostname_mismatch"
          ? "Token xác minh Turnstile không hợp lệ cho tên miền hiện tại."
          : "Xác minh Cloudflare Turnstile thất bại hoặc đã hết hạn. Vui lòng thử lại.",
    };
  }

  return { ok: true, hostname: outcome.hostname };
}
