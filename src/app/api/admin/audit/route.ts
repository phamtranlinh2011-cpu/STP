import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    const db = adminDb();
    const [adminSnap, userSnap] = await Promise.all([
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("users").doc(decoded.uid).get(),
    ]);
    const role = adminSnap.get("role");
    if (!adminSnap.exists || !["admin", "super_admin"].includes(String(role)) || userSnap.get("status") !== "active") {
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
