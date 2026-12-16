import { NextResponse } from "next/server";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "sessions-revoke", { limit: 6, windowMs: 15 * 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thu hồi phiên quá nhiều lần. Vui lòng thử lại sau." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const [account, profile] = await Promise.all([adminAuth().getUser(decoded.uid), db.collection("users").doc(decoded.uid).get()]);
    if (account.disabled || !profile.exists || profile.get("status") !== "active") return NextResponse.json({ message: "Account is not active" }, { status: 403 });
    await adminAuth().revokeRefreshTokens(decoded.uid);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ message: "Unable to revoke sessions." }, { status: 400 }); }
}
