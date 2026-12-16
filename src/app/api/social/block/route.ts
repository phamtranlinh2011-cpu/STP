import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Dịch vụ cộng đồng chưa được cấu hình." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Vui lòng đăng nhập." }, { status: 401 });

  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Tài khoản chưa đủ điều kiện." }, { status: 403 });
    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "social-block", { limit: 15, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const account = await adminAuth().getUser(decoded.uid);
    if (account.disabled) return NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403 });

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return NextResponse.json({ message: "Dữ liệu quá lớn." }, { status: 413 });
    const body = JSON.parse(raw) as { targetUid?: unknown; blocked?: unknown };
    const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || targetUid === decoded.uid || typeof body.blocked !== "boolean") return NextResponse.json({ message: "Không thể tự chặn chính mình." }, { status: 400 });

    const [actor, target, privateActor, adminActor, targetAdmin, targetAccount] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("users").doc(targetUid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("admins").doc(targetUid).get(),
      adminAuth().getUser(targetUid).catch(() => null),
    ]);
    const actorIsAdmin =
      (adminActor.exists && ["admin", "super_admin"].includes(String(adminActor.get("role"))))
      || isBootstrappedSuperAdminIdentity(account.email || decoded.email, decoded.email_verified === true);
    const targetIsAdmin =
      (targetAdmin.exists && ["admin", "super_admin"].includes(String(targetAdmin.get("role"))))
      || isBootstrappedSuperAdminIdentity(targetAccount?.email, targetAccount?.emailVerified === true);
    if (!actor.exists || actor.get("status") !== "active" || (!actorIsAdmin && !isActivePrivateUserData(privateActor.data()))) return NextResponse.json({ message: "Tài khoản chưa xác minh hoặc đã bị khóa." }, { status: 403 });
    if (!target.exists || target.get("status") !== "active" || targetIsAdmin) return NextResponse.json({ message: "Không thể chặn tài khoản này." }, { status: 404 });

    const blockRef = db.collection("userBlocks").doc(`${decoded.uid}_${targetUid}`);
    const outboundFollowRef = db.collection("follows").doc(`${decoded.uid}_${targetUid}`);
    const inboundFollowRef = db.collection("follows").doc(`${targetUid}_${decoded.uid}`);
    const result = await db.runTransaction(async transaction => {
      const [block, outboundFollow, inboundFollow] = await Promise.all([
        transaction.get(blockRef), transaction.get(outboundFollowRef), transaction.get(inboundFollowRef),
      ]);
      if (body.blocked === true) {
        if (!block.exists) transaction.create(blockRef, { blockerUid: decoded.uid, blockedUid: targetUid, createdAt: FieldValue.serverTimestamp() });
        if (outboundFollow.exists) transaction.delete(outboundFollowRef);
        if (inboundFollow.exists) transaction.delete(inboundFollowRef);
        return { blocked: true };
      }
      if (block.exists) transaction.delete(blockRef);
      return { blocked: false };
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Không thể cập nhật danh sách chặn." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
