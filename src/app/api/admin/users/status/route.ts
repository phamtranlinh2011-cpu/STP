import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 2048) return NextResponse.json({ message: "Payload too large" }, { status: 413 });
    const body = JSON.parse(rawBody) as { uid?: unknown; status?: unknown };
    const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";
    const nextStatus = body.status === "suspended" ? "suspended" : body.status === "active" ? "active" : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || !nextStatus || targetUid === decoded.uid) return NextResponse.json({ message: "Invalid target or status." }, { status: 400 });

    const db = adminDb();
    const adminRef = db.collection("admins").doc(decoded.uid);
    const actorRef = db.collection("users").doc(decoded.uid);
    const targetRef = db.collection("users").doc(targetUid);
    const auth = adminAuth();
    const [adminSnap, actorSnap, targetSnap, targetPrivate, targetAdmin, actorAuth, targetAuth] = await Promise.all([
      adminRef.get(), actorRef.get(), targetRef.get(),
      db.collection("privateUsers").doc(targetUid).get(),
      db.collection("admins").doc(targetUid).get(),
      auth.getUser(decoded.uid),
      auth.getUser(targetUid),
    ]);
    const isBootstrappedActor = isBootstrappedSuperAdminIdentity(decoded.email || actorAuth.email, decoded.email_verified === true);
    const hasSuperDoc = adminSnap.exists && adminSnap.get("role") === "super_admin";
    const actorAllowed = !actorAuth.disabled && (isBootstrappedActor
      ? (!actorSnap.exists || actorSnap.get("status") !== "suspended")
      : (hasSuperDoc && actorSnap.exists && actorSnap.get("status") === "active"));
    if (!actorAllowed) return NextResponse.json({ message: "Only an active super administrator can manage accounts." }, { status: 403 });
    const targetIsBootstrappedSuper = isBootstrappedSuperAdminIdentity(targetAuth.email, targetAuth.emailVerified);
    if (!targetSnap.exists || targetAdmin.exists || targetIsBootstrappedSuper) return NextResponse.json({ message: "Target account does not exist or is privileged." }, { status: 404 });
    if (nextStatus === "active" && !isActivePrivateUserData(targetPrivate.data())) {
      return NextResponse.json({ message: "This account has not completed member verification." }, { status: 409 });
    }

    await auth.updateUser(targetUid, { disabled: nextStatus === "suspended" });
    try {
      await db.runTransaction(async (transaction) => {
        const freshTarget = await transaction.get(targetRef);
        if (!freshTarget.exists || (freshTarget.get("status") === "suspended" && nextStatus === "active" && !isActivePrivateUserData(targetPrivate.data()))) {
          throw new Error("Account state changed; retry the operation.");
        }
        transaction.update(targetRef, { status: nextStatus, updatedAt: FieldValue.serverTimestamp() });
      });
    } catch (error) {
      await auth.updateUser(targetUid, { disabled: targetAuth.disabled }).catch(() => undefined);
      throw error;
    }
    try {
      await db.collection("auditLogs").add({
        actorUid: decoded.uid,
        actorRole: "super_admin",
        action: nextStatus === "suspended" ? "account.suspend" : "account.activate",
        entityType: "user",
        entityId: targetUid,
        summary: `${nextStatus === "suspended" ? "Suspended" : "Activated"} a member account.`,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch { /* Account state is already committed; do not report a false failure. */ }
    return NextResponse.json({ ok: true, status: nextStatus }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const errCode = typeof err === "object" && err && "code" in err ? String((err as { code?: unknown }).code || "") : "";
    const errMsg = err instanceof Error ? err.message : "";
    const isBackendUnavailable =
      errCode === "7"
      || errCode === "14"
      || /permission[- ]denied|insufficient|credential|iam|unavailable/i.test(`${errCode} ${errMsg}`);
    return NextResponse.json(
      { message: isBackendUnavailable ? "Admin service is unavailable for account status updates." : "Unable to update account status." },
      { status: isBackendUnavailable ? 503 : 400 },
    );
  }
}
