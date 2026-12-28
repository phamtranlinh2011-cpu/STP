import { NextResponse, type NextRequest } from "next/server";
import {
  classifyApiPolicy,
  isAllowedApiMethod,
} from "@/lib/security/rate-limit-core.mjs";
import { checkEdgeApiRateLimitAsync, rateLimitHeaders } from "@/lib/security/rate-limit";

function buildNonceCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV !== "production";
  const isStrictSelfFraming = process.env.VERCEL === "1" || process.env.STP_STRICT_CSP === "true";
  const frameAncestors = isStrictSelfFraming
    ? "frame-ancestors 'self'"
    : "frame-ancestors 'self' https://aistudio.google.com";

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval' 'unsafe-inline'" : ""} https://challenges.cloudflare.com https://apis.google.com https://www.gstatic.com https://va.vercel-scripts.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    `connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://storage.googleapis.com https://challenges.cloudflare.com https://vitals.vercel-insights.com https://va.vercel-scripts.com wss://*.firebaseio.com${isDev ? " ws://localhost:* ws://127.0.0.1:*" : ""}`,
    "frame-src 'self' https://challenges.cloudflare.com https://*.firebaseapp.com https://accounts.google.com",
    frameAncestors,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!pathname.startsWith("/api/")) {
    const nonce = btoa(crypto.randomUUID());
    const csp = buildNonceCsp(nonce);
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);

    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });
    response.headers.set("Content-Security-Policy", csp);
    response.headers.set("X-Content-Type-Options", "nosniff");
    return response;
  }

  if (!isAllowedApiMethod(request.method)) {
    return NextResponse.json(
      { message: "Method not allowed." },
      { status: 405, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (request.method === "OPTIONS") {
    return NextResponse.next();
  }

  const policy = classifyApiPolicy(pathname, request.method);
  const contentLengthRaw = request.headers.get("content-length");
  if (contentLengthRaw) {
    const contentLength = Number(contentLengthRaw);
    if (Number.isFinite(contentLength) && contentLength > policy.maxBodyBytes) {
      return NextResponse.json(
        { message: "Yêu cầu vượt quá kích thước cho phép." },
        { status: 413, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const { decision } = await checkEdgeApiRateLimitAsync(request.headers, pathname, request.method);
  const rlHeaders = rateLimitHeaders(decision);

  if (!decision.allowed) {
    return NextResponse.json(
      {
        message: decision.penalized
          ? "Hệ thống phát hiện lưu lượng bất thường từ kết nối của bạn. Vui lòng thử lại sau ít phút."
          : "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây.",
        code: "RATE_LIMITED",
      },
      {
        status: 429,
        headers: {
          ...rlHeaders,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }

  const response = NextResponse.next();
  for (const [key, value] of Object.entries(rlHeaders)) {
    response.headers.set(key, value);
  }
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export const config = {
  matcher: [
    "/api/:path*",
    "/((?!_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|css|js|map|json|txt|woff|woff2)$).*)",
  ],
};
