import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, adminStorageBucket, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { reencodeValidatedImage } from "@/lib/media-reencode.mjs";
import { storagePathFromValue } from "@/lib/media-server";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 30;

// Keep the complete multipart request below common serverless request-body limits.
const MAX_REQUEST_BYTES = 4.25 * 1024 * 1024;
const MAX_BYTES: Record<string, number> = {
  avatar: 3 * 1024 * 1024,
  cover: 4 * 1024 * 1024,
  forum: 4 * 1024 * 1024,
  opportunity: 4 * 1024 * 1024,
};

async function requireActiveMember(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token || !hasAdminCredentials) throw new Error("UNAVAILABLE");
  const auth = adminAuth();
  const decoded = await auth.verifyIdToken(token, true);
  if (decoded.email_verified !== true || decoded.mustChangePassword === true) throw new Error("FORBIDDEN");
  const account = await auth.getUser(decoded.uid);
  if (account.disabled) throw new Error("FORBIDDEN");
  const db = adminDb();
  const [user, privateUser, admin] = await Promise.all([
    db.collection("users").doc(decoded.uid).get(),
    db.collection("privateUsers").doc(decoded.uid).get(),
    db.collection("admins").doc(decoded.uid).get(),
  ]);
  const isAdmin = (admin.exists && ["admin", "super_admin"].includes(String(admin.get("role"))))
    || isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
  if (!user.exists || user.get("status") !== "active") throw new Error("FORBIDDEN");
  if (!isAdmin && (!privateUser.exists || !isActivePrivateUserData(privateUser.data()))) throw new Error("FORBIDDEN");
  return { uid: decoded.uid, db, isAdmin };
}

function jsonError(message: string, status: number, extraHeaders?: Record<string, string>) {
  return NextResponse.json({ message }, { status, headers: { ...extraHeaders, "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!hasAdminCredentials) return jsonError("Máy chủ chưa cấu hình dịch vụ lưu trữ an toàn.", 503);
  try {
    const { uid, db, isAdmin } = await requireActiveMember(request);
    const burst = await enforceSharedUserRateLimit(db, uid, "media-upload", { limit: 15, windowMs: 60_000 });
    if (!burst.allowed) return jsonError("Bạn tải ảnh lên quá nhanh. Vui lòng thử lại sau ít giây.", 429, rateLimitHeaders(burst));
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_REQUEST_BYTES) return jsonError("Yêu cầu tải ảnh vượt quá giới hạn 4 MB.", 413);
    const form = await request.formData();
    const purpose = String(form.get("purpose") || "");
    const file = form.get("file");
    if ((purpose !== "avatar" && purpose !== "cover" && purpose !== "forum" && purpose !== "opportunity") || !(file instanceof File)) {
      return jsonError("Loại ảnh hoặc tệp tải lên không hợp lệ.", 400);
    }
    if (purpose === "opportunity" && !isAdmin) {
      return jsonError("Chỉ quản trị viên mới có thể tải ảnh cơ hội.", 403);
    }
    if (file.size <= 0 || file.size > MAX_BYTES[purpose]) return jsonError(`Ảnh vượt quá giới hạn ${Math.floor(MAX_BYTES[purpose] / (1024 * 1024))} MB.`, 413);

    const rawBytes = Buffer.from(await file.arrayBuffer());
    let reencoded: Awaited<ReturnType<typeof reencodeValidatedImage>>;
    try {
      reencoded = await reencodeValidatedImage(rawBytes, file.type, purpose);
    } catch {
      return jsonError("Nội dung tệp không phải ảnh JPG, PNG hoặc WebP hợp lệ.", 415);
    }

    const day = new Date().toISOString().slice(0, 10);
    const quotaRef = db.collection("mediaUploadUsage").doc(`${uid}_${day}`);
    const allowed = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(quotaRef);
      const count = Math.max(0, Number(snapshot.get("count") || 0));
      const totalBytes = Math.max(0, Number(snapshot.get("bytes") || 0));
      if (count >= 30 || totalBytes + reencoded.buffer.length > 50 * 1024 * 1024) return false;
      transaction.set(quotaRef, { uid, date: day, count: count + 1, bytes: totalBytes + reencoded.buffer.length, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return true;
    });
    if (!allowed) return jsonError("Bạn đã đạt giới hạn tải ảnh trong ngày. Vui lòng thử lại ngày mai.", 429);

    const folder =
      purpose === "avatar"
        ? "avatars"
        : purpose === "cover"
          ? "profile-covers"
          : purpose === "opportunity"
            ? "opportunity-images"
            : "forum-images";
    const objectPath = `${folder}/${uid}/${randomUUID()}.${reencoded.extension}`;
    const checksum = createHash("sha256").update(reencoded.buffer).digest("hex");
    const fileRef = adminStorageBucket().file(objectPath);
    await fileRef.save(reencoded.buffer, {
      resumable: false,
      validation: "crc32c",
      metadata: {
        contentType: reencoded.contentType,
        cacheControl: "private, max-age=0, no-transform",
        metadata: { ownerUid: uid, purpose, sha256: checksum, verifiedSignature: "true", reencoded: "true" },
      },
    });
    const [signedUrl] = await fileRef.getSignedUrl({ action: "read", expires: Date.now() + 10 * 60 * 1000, version: "v4" });
    return NextResponse.json({ ok: true, path: objectPath, signedUrl, expiresInSeconds: 600 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "FORBIDDEN") return jsonError("Tài khoản không đủ điều kiện tải ảnh.", 403);
    if (error instanceof Error && error.message === "UNAVAILABLE") return jsonError("Không thể xác thực tài khoản hoặc máy chủ chưa cấu hình Firebase Admin.", 503);
    return jsonError("Không thể tải ảnh lên. Vui lòng thử lại.", 400);
  }
}

export async function DELETE(request: Request) {
  if (!hasAdminCredentials) return jsonError("Máy chủ chưa cấu hình dịch vụ lưu trữ an toàn.", 503);
  try {
    const { uid, isAdmin } = await requireActiveMember(request);
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return jsonError("Yêu cầu quá lớn.", 413);
    const body = JSON.parse(raw) as { path?: unknown };
    const objectPath = storagePathFromValue(body.path);
    const allowedPrefixes = [`avatars/${uid}/`, `profile-covers/${uid}/`, `forum-images/${uid}/`, ...(isAdmin ? ["opportunity-images/"] : [])];
    if (!objectPath || !allowedPrefixes.some(prefix => objectPath.startsWith(prefix)) || objectPath.includes("..") || objectPath.includes("\\")) return jsonError("Không có quyền xóa tệp này.", 403);
    await adminStorageBucket().file(objectPath).delete({ ignoreNotFound: true });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "FORBIDDEN") return jsonError("Tài khoản không đủ điều kiện.", 403);
    if (error instanceof Error && error.message === "UNAVAILABLE") return jsonError("Không thể xác thực tài khoản.", 503);
    return jsonError("Không thể xóa tệp.", 400);
  }
}
