import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import {
  clearRuntimeTurnstileConfig,
  clearStoredTurnstileConfig,
  parseAllowedHostnamesInput,
  resolveTurnstileConfig,
  saveRuntimeTurnstileConfig,
  saveStoredTurnstileConfig,
  validateTurnstileSecretKey,
  validateTurnstileSiteKey,
} from "@/lib/security/turnstile";
import {
  enforceSharedUserRateLimit,
  getEdgeBurstLimiter,
  rateLimitHeaders,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type VerifiedAdmin = {
  uid: string;
  email: string;
  role: "admin" | "super_admin";
  isSuperAdmin: boolean;
  db: ReturnType<typeof adminDb> | null;
};

async function requireAdminActor(request: Request): Promise<VerifiedAdmin | NextResponse> {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return NextResponse.json(
      { message: "Vui lòng đăng nhập lại." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!hasAdminCredentials) {
    try {
      const decoded = await adminAuth().verifyIdToken(token, false);
      if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
        return NextResponse.json(
          { message: "Bạn không có quyền truy cập khu vực này." },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      }
      const email = String(decoded.email || "").trim().toLowerCase();
      const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(email, true);
      const tokenRole = typeof decoded.role === "string" ? decoded.role : "";
      if (isBootstrappedSuper || tokenRole === "super_admin") {
        return { uid: decoded.uid, email, role: "super_admin", isSuperAdmin: true, db: null };
      }
      if (tokenRole === "admin") {
        return { uid: decoded.uid, email, role: "admin", isSuperAdmin: false, db: null };
      }
      return NextResponse.json(
        { message: "Chỉ quản trị viên mới được phép truy cập." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    } catch {
      return NextResponse.json(
        { message: "Phiên đăng nhập không hợp lệ." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json(
        { message: "Bạn không có quyền truy cập khu vực này." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json(
        { message: "Tài khoản đã bị vô hiệu hóa." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const db = adminDb();
    const [adminSnap, userSnap] = await Promise.all([
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("users").doc(decoded.uid).get(),
    ]);

    const email = String(decoded.email || account.email || "").trim().toLowerCase();
    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(email, decoded.email_verified === true);
    const adminDocRole = adminSnap.exists ? String(adminSnap.get("role") || "") : "";
    const isSuspended = userSnap.exists && userSnap.get("status") === "suspended";

    if (isBootstrappedSuper && !isSuspended) {
      return { uid: decoded.uid, email, role: "super_admin", isSuperAdmin: true, db };
    }

    if (
      ["admin", "super_admin"].includes(adminDocRole)
      && userSnap.exists
      && userSnap.get("status") === "active"
    ) {
      const role = adminDocRole === "super_admin" ? "super_admin" : "admin";
      return { uid: decoded.uid, email, role, isSuperAdmin: role === "super_admin", db };
    }

    return NextResponse.json(
      { message: "Chỉ quản trị viên mới được phép truy cập." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { message: "Phiên đăng nhập không hợp lệ." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
}

async function checkRateLimit(actor: VerifiedAdmin) {
  if (actor.db) {
    return enforceSharedUserRateLimit(actor.db, actor.uid, "admin-turnstile-config", {
      limit: 15,
      windowMs: 60_000,
    });
  }
  return getEdgeBurstLimiter().consume(`admin-turnstile-config:${actor.uid}`, {
    bucket: "admin-turnstile-config",
    limit: 15,
    windowMs: 60_000,
    penaltyThreshold: 8,
    penaltyMs: 180_000,
    maxBodyBytes: 8_192,
  });
}

function serverAuthIsReady(): boolean {
  const hashSecret = process.env.IDENTIFIER_HASH_SECRET?.trim() || "";
  return hasAdminCredentials && hashSecret.length >= 32;
}

export async function GET(request: Request) {
  const actor = await requireAdminActor(request);
  if (actor instanceof NextResponse) return actor;

  try {
    const resolved = await resolveTurnstileConfig(actor.db);
    return NextResponse.json(
      {
        configured: resolved.configured,
        source: resolved.source,
        persistent: resolved.persistent,
        enabled: resolved.enabled,
        siteKey: resolved.siteKey,
        maskedSecret: resolved.maskedSecret,
        allowedHostnames: resolved.allowedHostnames,
        envConfigured: resolved.envConfigured,
        adminConfigured: resolved.adminConfigured,
        memoryConfigured: resolved.memoryConfigured,
        updatedAt: resolved.updatedAt,
        updatedByEmail: resolved.updatedByEmail,
        canManage: actor.isSuperAdmin,
        storageMode: actor.db ? "firestore" : "memory",
        serverAuthReady: serverAuthIsReady(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { message: "Không thể đọc cấu hình Cloudflare Turnstile." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(request: Request) {
  const actor = await requireAdminActor(request);
  if (actor instanceof NextResponse) return actor;

  if (!actor.isSuperAdmin) {
    return NextResponse.json(
      { message: "Chỉ Super Admin mới có quyền cấu hình Cloudflare Turnstile." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rate = await checkRateLimit(actor);
  if (!rate.allowed) {
    return NextResponse.json(
      { message: "Thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
      { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
    );
  }

  let body: { siteKey?: unknown; secretKey?: unknown; allowedHostnames?: unknown; enabled?: unknown };
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    body = parsed as typeof body;
  } catch {
    return NextResponse.json(
      { message: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const siteCheck = validateTurnstileSiteKey(body.siteKey);
  if (!siteCheck.ok) {
    return NextResponse.json(
      { message: siteCheck.message },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawSecret = typeof body.secretKey === "string" ? body.secretKey.trim() : "";
  if (rawSecret) {
    const secretCheck = validateTurnstileSecretKey(rawSecret);
    if (!secretCheck.ok) {
      return NextResponse.json(
        { message: secretCheck.message },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const allowedHostnames = parseAllowedHostnamesInput(body.allowedHostnames);
  const enabled = body.enabled === true;

  try {
    const updated = actor.db
      ? await saveStoredTurnstileConfig(actor.db, {
          siteKey: siteCheck.value,
          secretKey: rawSecret || undefined,
          allowedHostnames,
          enabled,
          actorUid: actor.uid,
          actorEmail: actor.email,
        })
      : await saveRuntimeTurnstileConfig({
          siteKey: siteCheck.value,
          secretKey: rawSecret || undefined,
          allowedHostnames,
          enabled,
          actorEmail: actor.email,
        });

    if (actor.db) {
      await actor.db.collection("auditLogs").add({
        actorUid: actor.uid,
        actorRole: actor.role,
        action: "turnstile_config.update",
        entityType: "settings",
        entityId: "turnstileConfig",
        summary: `Updated Cloudflare Turnstile config (enabled=${enabled}, hosts=${allowedHostnames.length})`,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json(
      {
        ...updated,
        canManage: true,
        storageMode: actor.db ? "firestore" : "memory",
        serverAuthReady: serverAuthIsReady(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error && error.message ? error.message : "Không thể lưu cấu hình Turnstile." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function DELETE(request: Request) {
  const actor = await requireAdminActor(request);
  if (actor instanceof NextResponse) return actor;

  if (!actor.isSuperAdmin) {
    return NextResponse.json(
      { message: "Chỉ Super Admin mới có quyền xóa cấu hình Cloudflare Turnstile." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rate = await checkRateLimit(actor);
  if (!rate.allowed) {
    return NextResponse.json(
      { message: "Thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
      { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
    );
  }

  try {
    const cleared = actor.db
      ? await clearStoredTurnstileConfig(actor.db)
      : await clearRuntimeTurnstileConfig();

    if (actor.db) {
      await actor.db.collection("auditLogs").add({
        actorUid: actor.uid,
        actorRole: actor.role,
        action: "turnstile_config.clear",
        entityType: "settings",
        entityId: "turnstileConfig",
        summary: "Cleared admin-managed Cloudflare Turnstile config",
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json(
      {
        ...cleared,
        canManage: true,
        storageMode: actor.db ? "firestore" : "memory",
        serverAuthReady: serverAuthIsReady(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { message: "Không thể xóa cấu hình Cloudflare Turnstile." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
