import { NextResponse } from "next/server";
import { FieldValue, type Timestamp } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const ALLOWED_STATUSES = new Set(["reviewing", "rejected", "approved"]);
const FINAL_OR_LOCKED_STATUSES = new Set(["approved", "processing"]);

function toIsoOrNull(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && "toDate" in value && typeof (value as Timestamp).toDate === "function") {
    try {
      return (value as Timestamp).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

async function resolveAdminActor(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return { error: NextResponse.json({ message: "Unauthorized" }, { status: 401 }) } as const;
  }

  const auth = adminAuth();
  const decoded = await auth.verifyIdToken(token, true);
  if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
    return { error: NextResponse.json({ message: "Forbidden" }, { status: 403 }) } as const;
  }

  const account = await auth.getUser(decoded.uid);
  if (account.disabled) {
    return { error: NextResponse.json({ message: "Forbidden" }, { status: 403 }) } as const;
  }

  const db = adminDb();
  const [adminSnap, actorSnap] = await Promise.all([
    db.collection("admins").doc(decoded.uid).get(),
    db.collection("users").doc(decoded.uid).get(),
  ]);

  const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(
    decoded.email || account.email,
    decoded.email_verified === true,
  );
  const adminDocRole = adminSnap.exists ? String(adminSnap.get("role") || "") : "";
  const hasAdminDoc = adminDocRole === "admin" || adminDocRole === "super_admin";
  const role: "admin" | "super_admin" | null =
    isBootstrappedSuper || adminDocRole === "super_admin"
      ? "super_admin"
      : adminDocRole === "admin"
        ? "admin"
        : null;

  const actorAllowed = isBootstrappedSuper
    ? !actorSnap.exists || actorSnap.get("status") !== "suspended"
    : hasAdminDoc && actorSnap.exists && actorSnap.get("status") === "active";

  if (!role || !actorAllowed) {
    return {
      error: NextResponse.json(
        { message: "Chỉ quản trị viên đang hoạt động mới có quyền xử lý yêu cầu xóa tài khoản." },
        { status: 403 },
      ),
    } as const;
  }

  return { db, uid: decoded.uid, role } as const;
}

export async function GET(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  }
  try {
    const actor = await resolveAdminActor(request);
    if ("error" in actor) return actor.error;

    let snap;
    try {
      snap = await actor.db
        .collection("accountDeletionRequests")
        .orderBy("createdAt", "desc")
        .limit(100)
        .get();
    } catch {
      snap = await actor.db.collection("accountDeletionRequests").limit(100).get();
    }

    const requests = snap.docs
      .map((docSnap) => {
        const data = docSnap.data();
        return {
          uid: docSnap.id,
          email: typeof data.email === "string" ? data.email : null,
          status: typeof data.status === "string" ? data.status : "pending",
          requestCount: Number.isFinite(Number(data.requestCount)) ? Math.max(1, Math.floor(Number(data.requestCount))) : 1,
          createdAt: toIsoOrNull(data.createdAt),
          updatedAt: toIsoOrNull(data.updatedAt),
          reviewedAt: toIsoOrNull(data.reviewedAt),
          reviewerUid: typeof data.reviewerUid === "string" ? data.reviewerUid : null,
        };
      })
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

    return NextResponse.json({ requests }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json(
      { message: "Không thể tải danh sách yêu cầu xóa tài khoản." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  }
  try {
    const actor = await resolveAdminActor(request);
    if ("error" in actor) return actor.error;

    const rate = await enforceSharedUserRateLimit(actor.db, actor.uid, "admin-deletion-review", {
      limit: 30,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 2_048) {
      return NextResponse.json({ message: "Payload too large" }, { status: 413 });
    }
    let body: { uid?: unknown; status?: unknown };
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid JSON");
      body = parsed as { uid?: unknown; status?: unknown };
    } catch {
      return NextResponse.json({ message: "Dữ liệu gửi lên không hợp lệ." }, { status: 400 });
    }

    const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";
    const nextStatus = typeof body.status === "string" ? body.status.trim().toLowerCase() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || !ALLOWED_STATUSES.has(nextStatus)) {
      return NextResponse.json({ message: "Yêu cầu hoặc trạng thái không hợp lệ." }, { status: 400 });
    }
    if (nextStatus === "approved" && actor.role !== "super_admin") {
      return NextResponse.json(
        { message: "Chỉ super_admin mới có quyền duyệt xóa tài khoản." },
        { status: 403 },
      );
    }

    const reqRef = actor.db.collection("accountDeletionRequests").doc(targetUid);
    const result = await actor.db.runTransaction(async (tx) => {
      const snap = await tx.get(reqRef);
      if (!snap.exists) {
        return { ok: false as const, status: 404, message: "Không tìm thấy yêu cầu xóa tài khoản." };
      }
      const currentStatus = String(snap.get("status") || "pending");
      if (FINAL_OR_LOCKED_STATUSES.has(currentStatus) && currentStatus !== nextStatus) {
        return {
          ok: false as const,
          status: 409,
          message: "Yêu cầu này đã được duyệt hoặc đang xử lý nên không thể thay đổi trạng thái.",
        };
      }
      const now = FieldValue.serverTimestamp();
      tx.update(reqRef, {
        status: nextStatus,
        reviewedAt: now,
        reviewerUid: actor.uid,
      });
      return { ok: true as const, status: nextStatus };
    });

    if (!result.ok) {
      return NextResponse.json(
        { message: result.message },
        { status: result.status, headers: { "Cache-Control": "no-store" } },
      );
    }

    try {
      await actor.db.collection("auditLogs").add({
        actorUid: actor.uid,
        actorRole: actor.role,
        action: "account_deletion.review",
        entityType: "accountDeletionRequest",
        entityId: targetUid,
        summary: `Updated account deletion request status to ${result.status}.`,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch {
      // Status change is already committed.
    }

    return NextResponse.json(
      { ok: true, uid: targetUid, status: result.status },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { message: "Không thể cập nhật trạng thái yêu cầu xóa tài khoản." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
