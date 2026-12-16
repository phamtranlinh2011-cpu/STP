import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { classifyDeletionRequestState } from "@/lib/account-deletion.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true) return NextResponse.json({ message: "Vui lòng xác minh email." }, { status: 403 });
    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "account-deletion", { limit: 5, windowMs: 60 * 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn đã gửi yêu cầu xóa tài khoản quá nhiều lần. Vui lòng thử lại sau." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return NextResponse.json({ message: "Payload too large" }, { status: 413 });
    const body = JSON.parse(raw) as { confirmation?: unknown };
    if (body.confirmation !== "DELETE MY ACCOUNT") return NextResponse.json({ message: "Confirmation phrase is invalid." }, { status: 400 });
    const auth = adminAuth();
    const [account, profile] = await Promise.all([auth.getUser(decoded.uid), db.collection("users").doc(decoded.uid).get()]);
    if (account.disabled || !profile.exists || profile.get("status") !== "active") return NextResponse.json({ message: "Account is not active" }, { status: 403 });
    const requestRef = db.collection("accountDeletionRequests").doc(decoded.uid);
    const result = await db.runTransaction(async transaction => {
      const existing = await transaction.get(requestRef);
      const classification = classifyDeletionRequestState(existing.exists, existing.get("status"));
      if (!classification.canSubmit) {
        if (classification.category === "unknown") {
          return { outcome: "unexpected" as const, status: classification.status };
        }
        return { outcome: "alreadyRequested" as const, status: classification.status || "pending" };
      }
      transaction.set(requestRef, {
        uid: decoded.uid,
        email: account.email || null,
        status: "pending",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        requestCount: Math.max(0, Number(existing.get("requestCount") || 0)) + 1,
      });
      return { outcome: "created" as const, status: "pending" };
    });
    if (result.outcome === "unexpected") {
      return NextResponse.json(
        {
          message: "Trạng thái yêu cầu xóa tài khoản hiện tại không hợp lệ để gửi lại.",
          status: result.status,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { ok: true, alreadyRequested: result.outcome === "alreadyRequested", status: result.status },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch { return NextResponse.json({ message: "Unable to submit deletion request." }, { status: 400 }); }
}
