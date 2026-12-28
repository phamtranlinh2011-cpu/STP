import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { applyContributionDeltaInTransaction } from "@/lib/firebase/contribution-stats";
import { isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { buildSearchTokens } from "@/lib/search-index.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const VALID_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const ALLOWED_STATUSES = new Set(["pending", "published", "rejected", "archived"]);

export async function PATCH(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Admin service is not configured." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!token) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }

    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    const db = adminDb();
    const [adminSnap, userSnap] = await Promise.all([
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("users").doc(decoded.uid).get(),
    ]);
    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    const adminRole = adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role") || ""))
      ? String(adminSnap.get("role"))
      : null;
    const role = adminRole || (isBootstrappedSuper ? "super_admin" : "");
    const actorAllowed = isBootstrappedSuper
      ? !userSnap.exists || userSnap.get("status") !== "suspended"
      : Boolean(adminRole) && userSnap.exists && userSnap.get("status") === "active";
    if (!role || !actorAllowed) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "admin-material-status", { limit: 45, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Too many moderation actions. Please retry shortly." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 4096) {
      return NextResponse.json({ message: "Payload too large." }, { status: 413, headers: { "Cache-Control": "no-store" } });
    }
    const body = JSON.parse(raw) as { id?: unknown; status?: unknown; reviewNote?: unknown };
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const nextStatus = typeof body.status === "string" ? body.status.trim() : "";
    const note = typeof body.reviewNote === "string" ? body.reviewNote.trim().slice(0, 500) : "";

    if (!VALID_ID_RE.test(id) || !ALLOWED_STATUSES.has(nextStatus)) {
      return NextResponse.json({ message: "Invalid material status payload." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }

    const materialRef = db.collection("materials").doc(id);
    let title = id;
    let prevStatus = "";

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(materialRef);
      if (!snap.exists) throw new Error("NOT_FOUND");
      const data = snap.data() || {};
      prevStatus = String(data.status || "");
      title = String(data.title || id).slice(0, 160);
      const authorId = typeof data.authorId === "string" ? data.authorId.trim() : "";
      const authorName = typeof data.authorName === "string" ? data.authorName.trim() : "";

      const wasPublished = prevStatus === "published";
      const willBePublished = nextStatus === "published";
      const materialDelta = wasPublished === willBePublished ? 0 : (willBePublished ? 1 : -1);

      if (materialDelta !== 0 && authorId) {
        await applyContributionDeltaInTransaction(tx, db, authorId, { materials: materialDelta }, authorName);
      }

      const searchTokens = willBePublished
        ? buildSearchTokens(data.title, data.summary, data.category, data.format, data.subject, data.courseCode)
        : [];

      tx.update(materialRef, {
        status: nextStatus,
        ...(note ? { reviewNote: note } : {}),
        updatedAt: FieldValue.serverTimestamp(),
        ...(willBePublished
          ? { searchTokens, searchIndexedAt: FieldValue.serverTimestamp() }
          : { searchTokens: FieldValue.delete(), searchIndexedAt: FieldValue.delete() }),
      });
    });

    try {
      await db.collection("auditLogs").add({
        actorUid: decoded.uid,
        actorRole: role,
        action: `material.${nextStatus}`,
        entityType: "material",
        entityId: id,
        summary: `Changed material status (${prevStatus} -> ${nextStatus}): ${title}`,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch { /* non-fatal */ }

    return NextResponse.json({ ok: true, id, status: nextStatus }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof Error && err.message === "NOT_FOUND") {
      return NextResponse.json({ message: "Material not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ message: "Unable to update material status." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
