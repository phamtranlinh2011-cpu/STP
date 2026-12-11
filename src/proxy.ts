import { NextResponse, type NextRequest } from "next/server";
import {
  classifyApiPolicy,
  isAllowedApiMethod,
} from "@/lib/security/rate-limit-core.mjs";
import { checkEdgeApiRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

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

  const { decision } = checkEdgeApiRateLimit(request.headers, pathname, request.method);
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
  matcher: ["/api/:path*"],
};
