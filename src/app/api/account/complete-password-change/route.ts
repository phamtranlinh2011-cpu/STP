import { NextResponse } from "next/server";
import { adminAuth, hasAdminCredentials } from "@/lib/firebase/admin";
import appletConfig from "../../../../../firebase-applet-config.json";

export const runtime = "nodejs";

type AccountLookupResponse = {
  users?: Array<{ localId?: string; passwordUpdatedAt?: number | string }>;
};

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

    // Do not use checkRevoked here: updating a password can invalidate the prior refresh token.
    // The signed ID token plus the authoritative passwordUpdatedAt timestamp below prove the change.
    const decoded = await adminAuth().verifyIdToken(token);
    if (decoded.email_verified !== true) {
      return NextResponse.json({ message: "Hãy xác minh email quản trị trước." }, { status: 403 });
    }
    if (decoded.mustChangePassword !== true || (decoded.role !== "admin" && decoded.role !== "super_admin")) {
      return NextResponse.json({ ok: true });
    }

    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || appletConfig.apiKey;
    if (!apiKey) return NextResponse.json({ message: "Dịch vụ xác minh chưa được cấu hình." }, { status: 503 });

    const lookup = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: token }),
      cache: "no-store",
      signal: AbortSignal.timeout(7000)
    });
    if (!lookup.ok) return NextResponse.json({ message: "Không thể xác minh lần đổi mật khẩu." }, { status: 401 });

    const account = await lookup.json() as AccountLookupResponse;
    const record = account.users?.find(user => user.localId === decoded.uid);
    const passwordUpdatedAt = Number(record?.passwordUpdatedAt);
    const passwordChangeRequiredAt = Number(decoded.mustChangePasswordAt);
    if (!record || !Number.isFinite(passwordUpdatedAt) || !Number.isFinite(passwordChangeRequiredAt) || passwordChangeRequiredAt <= 0 || passwordUpdatedAt <= passwordChangeRequiredAt) {
      return NextResponse.json({ message: "Hãy đổi mật khẩu khởi tạo sang mật khẩu mới trước khi hoàn tất." }, { status: 409 });
    }

    if (!hasAdminCredentials) {
      return NextResponse.json({ message: "Máy chủ chưa cấu hình Service Account để cập nhật claim." }, { status: 503 });
    }

    const user = await adminAuth().getUser(decoded.uid);
    const nextClaims = { ...(user.customClaims || {}) };
    delete nextClaims.mustChangePassword;
    delete nextClaims.mustChangePasswordAt;
    await adminAuth().setCustomUserClaims(decoded.uid, nextClaims);

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Không thể xác nhận thay đổi mật khẩu." }, { status: 401 });
  }
}
