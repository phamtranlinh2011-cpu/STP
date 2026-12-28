import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  isBootstrappedSuperAdminIdentity,
  isPremiumToolPricing,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { buildSearchTokens } from "@/lib/search-index.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";
import { safeExternalUrl } from "@/lib/utils";

export const runtime = "nodejs";

async function requireActiveAdmin(request: Request) {
  if (!hasAdminCredentials) throw new Error("NOT_CONFIGURED");
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) throw new Error("UNAUTHORIZED");

  const auth = adminAuth();
  const decoded = await auth.verifyIdToken(token, true);
  if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
    throw new Error("FORBIDDEN");
  }
  const account = await auth.getUser(decoded.uid);
  if (account.disabled) throw new Error("FORBIDDEN");

  const db = adminDb();
  const [adminSnap, userSnap] = await Promise.all([
    db.collection("admins").doc(decoded.uid).get(),
    db.collection("users").doc(decoded.uid).get(),
  ]);
  const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(
    decoded.email || account.email,
    decoded.email_verified === true,
  );
  const adminRole =
    adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role") || ""))
      ? String(adminSnap.get("role"))
      : null;
  const role = adminRole || (isBootstrappedSuper ? "super_admin" : "");
  const actorAllowed = isBootstrappedSuper
    ? !userSnap.exists || userSnap.get("status") !== "suspended"
    : Boolean(adminRole) && userSnap.exists && userSnap.get("status") === "active";

  if (!role || !actorAllowed) throw new Error("FORBIDDEN");
  return { uid: decoded.uid, role, db };
}

function adminErrorResponse(error: unknown, fallbackMessage: string) {
  const code = error instanceof Error ? error.message : "";
  if (code === "NOT_CONFIGURED") {
    return NextResponse.json({ message: "Admin service is not configured." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (code === "UNAUTHORIZED") {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  if (code === "FORBIDDEN") {
    return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  if (code === "NOT_FOUND") {
    return NextResponse.json({ message: "Tool not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ message: fallbackMessage }, { status: 400, headers: { "Cache-Control": "no-store" } });
}

function validateToolPayload(body: Record<string, unknown>, requireStatus = false) {
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
  const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 2000) : "";
  const category = typeof body.category === "string" ? body.category.trim().slice(0, 60) : "";
  const pricing = typeof body.pricing === "string" ? body.pricing.trim().slice(0, 120) : "";
  const rawUrl = typeof body.sourceUrl === "string" ? body.sourceUrl.trim() : "";
  const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;
  const status = typeof body.status === "string" ? body.status.trim() : "published";

  if (title.length < 3 || summary.length < 10 || !category) {
    return { error: "Tên công cụ cần ít nhất 3 ký tự, mô tả ít nhất 10 ký tự và danh mục hợp lệ." };
  }
  if (rawUrl && !validUrl) {
    return { error: "URL công cụ phải bắt đầu bằng https:// hoặc http://." };
  }
  if (requireStatus && !["draft", "published", "archived"].includes(status)) {
    return { error: "Trạng thái công cụ không hợp lệ." };
  }
  if (!["draft", "published", "archived"].includes(status)) {
    return { error: "Trạng thái công cụ không hợp lệ." };
  }
  return {
    title,
    summary,
    category,
    pricing,
    validUrl,
    status: status as "draft" | "published" | "archived",
  };
}

export async function GET(request: Request) {
  try {
    const { db } = await requireActiveAdmin(request);
    const id = (new URL(request.url).searchParams.get("id") || "").trim();
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
      return NextResponse.json({ message: "Invalid tool ID." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    const [toolSnap, secretSnap] = await Promise.all([
      db.collection("tools").doc(id).get(),
      db.collection("toolSecrets").doc(id).get(),
    ]);
    if (!toolSnap.exists) {
      return NextResponse.json({ message: "Tool not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    const secretUrl = typeof secretSnap.get("sourceUrl") === "string" ? String(secretSnap.get("sourceUrl")) : "";
    const publicUrl = typeof toolSnap.get("sourceUrl") === "string" ? String(toolSnap.get("sourceUrl")) : "";
    return NextResponse.json(
      { id, sourceUrl: safeExternalUrl(secretUrl || publicUrl) || "" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminErrorResponse(error, "Unable to read protected tool URL.");
  }
}

export async function POST(request: Request) {
  try {
    const { uid, role, db } = await requireActiveAdmin(request);
    const rate = await enforceSharedUserRateLimit(db, uid, "admin-tools", { limit: 45, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Too many tool actions. Please retry shortly." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192) {
      return NextResponse.json({ message: "Payload too large." }, { status: 413 });
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const checked = validateToolPayload(parsed);
    if ("error" in checked) {
      return NextResponse.json({ message: checked.error }, { status: 400 });
    }

    const isPremium = isPremiumToolPricing(checked.pricing);
    const hasProtectedUrl = isPremium && Boolean(checked.validUrl);
    const toolRef = db.collection("tools").doc();
    const secretRef = db.collection("toolSecrets").doc(toolRef.id);
    const searchTokens =
      checked.status === "published"
        ? buildSearchTokens(checked.title, checked.summary, checked.category)
        : [];

    const batch = db.batch();
    batch.set(toolRef, {
      title: checked.title,
      summary: checked.summary,
      category: checked.category,
      ...(checked.pricing ? { pricing: checked.pricing } : {}),
      ...(!isPremium && checked.validUrl ? { sourceUrl: checked.validUrl } : {}),
      hasProtectedUrl,
      verified: true,
      status: checked.status,
      createdAt: FieldValue.serverTimestamp(),
      ...(checked.status === "published"
        ? { searchTokens, searchIndexedAt: FieldValue.serverTimestamp() }
        : {}),
    });
    if (hasProtectedUrl && checked.validUrl) {
      batch.set(secretRef, {
        sourceUrl: checked.validUrl,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();

    try {
      await db.collection("auditLogs").add({
        actorUid: uid,
        actorRole: role,
        action: "tool.create",
        entityType: "tool",
        entityId: toolRef.id,
        summary: `Created tool: ${checked.title}`,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch { /* non-fatal */ }

    return NextResponse.json(
      {
        id: toolRef.id,
        tool: {
          id: toolRef.id,
          title: checked.title,
          summary: checked.summary,
          category: checked.category,
          ...(checked.pricing ? { pricing: checked.pricing } : {}),
          ...(!isPremium && checked.validUrl ? { sourceUrl: checked.validUrl } : {}),
          hasProtectedUrl,
          verified: true,
          status: checked.status,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminErrorResponse(error, "Unable to create tool.");
  }
}

export async function PATCH(request: Request) {
  try {
    const { uid, role, db } = await requireActiveAdmin(request);
    const rate = await enforceSharedUserRateLimit(db, uid, "admin-tools", { limit: 45, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Too many tool actions. Please retry shortly." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192) {
      return NextResponse.json({ message: "Payload too large." }, { status: 413 });
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const id = typeof parsed.id === "string" ? parsed.id.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
      return NextResponse.json({ message: "Invalid tool ID." }, { status: 400 });
    }
    const checked = validateToolPayload(parsed, true);
    if ("error" in checked) {
      return NextResponse.json({ message: checked.error }, { status: 400 });
    }

    const toolRef = db.collection("tools").doc(id);
    const secretRef = db.collection("toolSecrets").doc(id);
    const existingSnap = await toolRef.get();
    if (!existingSnap.exists) throw new Error("NOT_FOUND");

    const existingData = existingSnap.data() || {};
    const existingHasProtectedUrl = Boolean(existingData.hasProtectedUrl);
    const hasSourceUrlField = Object.prototype.hasOwnProperty.call(parsed, "sourceUrl");
    const clearProtectedUrl = parsed.clearProtectedUrl === true;
    const isPremium = isPremiumToolPricing(checked.pricing);
    const shouldPreserveProtectedUrl =
      isPremium
      && existingHasProtectedUrl
      && !clearProtectedUrl
      && (!hasSourceUrlField || !checked.validUrl);
    const hasProtectedUrl = isPremium && (Boolean(checked.validUrl) || shouldPreserveProtectedUrl);
    const searchTokens =
      checked.status === "published"
        ? buildSearchTokens(checked.title, checked.summary, checked.category)
        : [];

    const batch = db.batch();
    batch.update(toolRef, {
      title: checked.title,
      summary: checked.summary,
      category: checked.category,
      pricing: checked.pricing ? checked.pricing : FieldValue.delete(),
      sourceUrl: !isPremium && checked.validUrl ? checked.validUrl : FieldValue.delete(),
      hasProtectedUrl,
      status: checked.status,
      updatedAt: FieldValue.serverTimestamp(),
      ...(checked.status === "published"
        ? { searchTokens, searchIndexedAt: FieldValue.serverTimestamp() }
        : { searchTokens: FieldValue.delete(), searchIndexedAt: FieldValue.delete() }),
    });
    if (isPremium && checked.validUrl) {
      batch.set(secretRef, {
        sourceUrl: checked.validUrl,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else if (!isPremium || clearProtectedUrl) {
      batch.delete(secretRef);
    }
    await batch.commit();

    try {
      await db.collection("auditLogs").add({
        actorUid: uid,
        actorRole: role,
        action: "tool.update",
        entityType: "tool",
        entityId: id,
        summary: `Updated tool: ${checked.title}`,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch { /* non-fatal */ }

    return NextResponse.json(
      {
        id,
        tool: {
          id,
          title: checked.title,
          summary: checked.summary,
          category: checked.category,
          ...(checked.pricing ? { pricing: checked.pricing } : {}),
          ...(!isPremium && checked.validUrl ? { sourceUrl: checked.validUrl } : {}),
          hasProtectedUrl,
          status: checked.status,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return adminErrorResponse(error, "Unable to update tool.");
  }
}

export async function DELETE(request: Request) {
  try {
    const { uid, role, db } = await requireActiveAdmin(request);
    const rate = await enforceSharedUserRateLimit(db, uid, "admin-tools", { limit: 45, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Too many tool actions. Please retry shortly." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const id = (new URL(request.url).searchParams.get("id") || "").trim();
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
      return NextResponse.json({ message: "Invalid tool ID." }, { status: 400 });
    }
    const toolRef = db.collection("tools").doc(id);
    const secretRef = db.collection("toolSecrets").doc(id);
    const existingSnap = await toolRef.get();
    if (!existingSnap.exists) throw new Error("NOT_FOUND");
    const title = String(existingSnap.get("title") || id);

    const batch = db.batch();
    batch.delete(toolRef);
    batch.delete(secretRef);
    await batch.commit();

    try {
      await db.collection("auditLogs").add({
        actorUid: uid,
        actorRole: role,
        action: "tools.delete",
        entityType: "tool",
        entityId: id,
        summary: `Deleted tools: ${title}`,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch { /* non-fatal */ }

    return NextResponse.json({ ok: true, id }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return adminErrorResponse(error, "Unable to delete tool.");
  }
}
