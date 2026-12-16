import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    const account = await auth.getUser(decoded.uid);
    if (account.disabled) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    const db = adminDb();
    const [adminSnap, userSnap] = await Promise.all([
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("users").doc(decoded.uid).get(),
    ]);
    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    const adminRole = adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role"))) ? String(adminSnap.get("role")) : null;
    const role = adminRole || (isBootstrappedSuper ? "super_admin" : "");
    const actorAllowed = isBootstrappedSuper
      ? (!userSnap.exists || userSnap.get("status") !== "suspended")
      : (Boolean(adminRole) && userSnap.exists && userSnap.get("status") === "active");
    if (!role || !actorAllowed) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 4096) return NextResponse.json({ message: "Payload too large" }, { status: 413 });
    const body = JSON.parse(rawBody) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action.trim() : "";
    const entityType = typeof body.entityType === "string" ? body.entityType.trim() : "";
    const entityId = typeof body.entityId === "string" ? body.entityId.trim().slice(0, 128) : "";
    const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 500) : "";
    if (!/^[a-z][a-z0-9_.-]{1,63}$/i.test(action) || !/^[a-z][a-z0-9_-]{1,40}$/i.test(entityType) || !summary) {
      return NextResponse.json({ message: "Invalid audit event" }, { status: 400 });
    }
    const ref = await db.collection("auditLogs").add({
      actorUid: decoded.uid,
      actorRole: role,
      action,
      entityType,
      entityId,
      summary,
      createdAt: FieldValue.serverTimestamp(),
    });
    return NextResponse.json({ ok: true, id: ref.id }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Unable to record audit event." }, { status: 400 });
  }
}
