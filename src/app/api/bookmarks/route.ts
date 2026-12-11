import { NextResponse } from "next/server";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

async function getMember(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return { error: NextResponse.json({ message: "Vui lòng đăng nhập để xem mục đã lưu." }, { status: 401 }) } as const;
  const decoded = await adminAuth().verifyIdToken(token, true);
  if (decoded.email_verified !== true || decoded.mustChangePassword === true) return { error: NextResponse.json({ message: "Phiên đăng nhập chưa đủ điều kiện." }, { status: 403 }) } as const;
  const account = await adminAuth().getUser(decoded.uid);
  if (account.disabled) return { error: NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403 }) } as const;
  const db = adminDb();
  const [profile, privateProfile, adminProfile] = await Promise.all([
    db.collection("users").doc(decoded.uid).get(),
    db.collection("privateUsers").doc(decoded.uid).get(),
    db.collection("admins").doc(decoded.uid).get(),
  ]);
  const isAdmin =
    (adminProfile.exists && ["admin", "super_admin"].includes(String(adminProfile.get("role"))))
    || isBootstrappedSuperAdminIdentity(account.email || decoded.email, decoded.email_verified === true);
  if (!profile.exists || profile.get("status") !== "active" || (!isAdmin && !isActivePrivateUserData(privateProfile.data()))) {
    return { error: NextResponse.json({ message: "Hồ sơ thành viên chưa được xác minh hoặc đã bị khóa." }, { status: 403 }) } as const;
  }
  return { uid: decoded.uid, db } as const;
}

export async function GET(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  try {
    const member = await getMember(request);
    if ("error" in member) return member.error;
    const snap = await member.db.collection("bookmarks").where("uid", "==", member.uid).limit(200).get();
    const items = snap.docs.map(item => {
      const data = item.data();
      return {
        id: item.id,
        uid: member.uid,
        itemId: String(data.itemId || ""),
        itemType: String(data.itemType || ""),
        title: String(data.title || "Nội dung đã lưu"),
        path: String(data.path || "/"),
        category: typeof data.category === "string" ? data.category : "",
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() || null,
      };
    }).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Không thể tải danh sách đã lưu." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}

export async function DELETE(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  try {
    const member = await getMember(request);
    if ("error" in member) return member.error;
    const rate = await enforceSharedUserRateLimit(member.db, member.uid, "bookmark-delete", { limit: 30, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(id)) return NextResponse.json({ message: "Mục đã lưu không hợp lệ." }, { status: 400 });
    const ref = member.db.collection("bookmarks").doc(id);
    const snap = await ref.get();
    if (!snap.exists || snap.get("uid") !== member.uid) return NextResponse.json({ message: "Không tìm thấy mục đã lưu." }, { status: 404 });
    await ref.delete();
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Không thể bỏ lưu mục này." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
