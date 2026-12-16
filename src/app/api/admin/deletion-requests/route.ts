import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";

export const runtime = "nodejs";

async function requireAdmin(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token || !hasAdminCredentials) throw new Error("UNAUTHORIZED");
  const auth = adminAuth();
  const decoded = await auth.verifyIdToken(token, true);
  if (decoded.email_verified !== true || decoded.mustChangePassword === true) throw new Error("FORBIDDEN");
  const account = await auth.getUser(decoded.uid);
  if (account.disabled) throw new Error("FORBIDDEN");
  const db = adminDb();
  const [admin, user] = await Promise.all([
    db.collection("admins").doc(decoded.uid).get(),
    db.collection("users").doc(decoded.uid).get(),
  ]);
  const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
  const adminRole = admin.exists && ["admin", "super_admin"].includes(String(admin.get("role"))) ? String(admin.get("role")) : null;
  const role = adminRole || (isBootstrappedSuper ? "super_admin" : "");
  const actorAllowed = isBootstrappedSuper
    ? (!user.exists || user.get("status") !== "suspended")
    : (Boolean(adminRole) && user.exists && user.get("status") === "active");
  if (!role || !actorAllowed) throw new Error("FORBIDDEN");
  return { uid: decoded.uid, role, db };
}

export async function GET(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  try {
    const { db } = await requireAdmin(request);
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const cursor = (url.searchParams.get("cursor") || "").trim();
    if (cursor && !/^[A-Za-z0-9_-]{1,128}$/.test(cursor)) {
      return NextResponse.json({ message: "Invalid pagination cursor." }, { status: 400 });
    }
    const rawLimit = Number(url.searchParams.get("limit") || "50");
    const pageLimit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(10, Math.floor(rawLimit))) : 50;
    const allowed = ["pending", "reviewing", "approved", "failed", "processing", "rejected"];
    const requestCollection = db.collection("accountDeletionRequests");
    let baseQuery = status && allowed.includes(status)
      ? requestCollection.where("status", "==", status).orderBy("createdAt", "desc")
      : requestCollection.orderBy("createdAt", "desc");
    if (cursor) {
      const cursorSnap = await requestCollection.doc(cursor).get();
      if (cursorSnap.exists) {
        baseQuery = baseQuery.startAfter(cursorSnap);
      }
    }
    const snapshot = await baseQuery.limit(pageLimit + 1).get();
    const hasMore = snapshot.docs.length > pageLimit;
    const pageDocs = hasMore ? snapshot.docs.slice(0, pageLimit) : snapshot.docs;
    const nextCursor = hasMore && pageDocs.length > 0 ? pageDocs[pageDocs.length - 1].id : null;
    const rows = pageDocs.map(item => ({
      id: item.id,
      uid: String(item.get("uid") || ""),
      email: typeof item.get("email") === "string" ? item.get("email") : "",
      status: String(item.get("status") || "pending"),
      createdAt: item.get("createdAt")?.toDate?.().toISOString?.() || null,
      reviewedAt: item.get("reviewedAt")?.toDate?.().toISOString?.() || null,
      reviewerUid: typeof item.get("reviewerUid") === "string" ? item.get("reviewerUid") : null,
    }));
    return NextResponse.json({ requests: rows, hasMore, nextCursor }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error && error.message === "FORBIDDEN" ? "Forbidden" : "Unable to load deletion requests.";
    const status = error instanceof Error && error.message === "FORBIDDEN" ? 403 : 401;
    return NextResponse.json({ message }, { status });
  }
}

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  try {
    const { uid, role, db } = await requireAdmin(request);
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return NextResponse.json({ message: "Payload too large." }, { status: 413 });
    const body = JSON.parse(raw) as { id?: unknown; status?: unknown };
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const status = body.status;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || !["reviewing", "rejected", "approved"].includes(String(status))) {
      return NextResponse.json({ message: "Invalid request or status." }, { status: 400 });
    }
    if (status === "approved" && role !== "super_admin") {
      return NextResponse.json({ message: "Only a Super Admin can approve irreversible account deletion." }, { status: 403 });
    }
    const ref = db.collection("accountDeletionRequests").doc(id);
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new Error("NOT_FOUND");
      const current = String(snap.get("status") || "pending");
      if (["rejected", "processed"].includes(current)) throw new Error("ALREADY_CLOSED");
      if (current === "approved" && status !== "approved") throw new Error("ALREADY_APPROVED");
      if (current === "processing") throw new Error("ALREADY_PROCESSING");
      transaction.update(ref, {
        status,
        reviewerUid: uid,
        reviewerRole: role,
        reviewedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    try {
      await db.collection("auditLogs").add({ actorUid: uid, actorRole: role, action: `account.deletion_request.${status}`, entityType: "accountDeletionRequest", entityId: id, summary: `Updated account deletion request status to ${status}.`, createdAt: FieldValue.serverTimestamp() });
    } catch { /* Status update already committed. */ }
    return NextResponse.json({ ok: true, status }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND") return NextResponse.json({ message: "Request not found." }, { status: 404 });
    if (error instanceof Error && error.message === "ALREADY_CLOSED") return NextResponse.json({ message: "This request is already closed." }, { status: 409 });
    if (error instanceof Error && ["ALREADY_APPROVED", "ALREADY_PROCESSING"].includes(error.message)) return NextResponse.json({ message: "This request is already approved or processing." }, { status: 409 });
    if (error instanceof Error && error.message === "FORBIDDEN") return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    return NextResponse.json({ message: "Unable to update deletion request." }, { status: 400 });
  }
}
