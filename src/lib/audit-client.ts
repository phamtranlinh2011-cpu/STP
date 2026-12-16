import { addDoc, collection, doc, getDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/client";
import { isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";

async function resolveClientAuditRole(uid: string, email: string | null, emailVerified: boolean): Promise<"admin" | "super_admin"> {
  if (isBootstrappedSuperAdminIdentity(email, emailVerified)) {
    return "super_admin";
  }
  if (!db) return "admin";
  try {
    const adminSnap = await getDoc(doc(db, "admins", uid));
    const role = adminSnap.exists() ? adminSnap.data()?.role : null;
    if (role === "super_admin") return "super_admin";
  } catch {
    // Fall back to standard admin role.
  }
  return "admin";
}

export async function logAdminAction(
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  const currentUser = auth?.currentUser;
  if (!currentUser) return;

  const cleanAction = action.trim().slice(0, 64);
  const cleanEntityType = entityType.trim().slice(0, 40);
  const cleanEntityId = entityId.trim().slice(0, 128);
  const cleanSummary = summary.trim().slice(0, 500);
  if (
    !/^[a-z][a-z0-9_.-]{1,63}$/i.test(cleanAction) ||
    !/^[a-z][a-z0-9_-]{1,39}$/i.test(cleanEntityType) ||
    !cleanSummary
  ) {
    return;
  }

  try {
    let loggedByServer = false;
    if (await isFirebaseAdminAvailable()) {
      const token = await currentUser.getIdToken();
      const response = await fetch("/api/admin/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: cleanAction,
          entityType: cleanEntityType,
          entityId: cleanEntityId,
          summary: cleanSummary,
        }),
        cache: "no-store",
      });
      if (response.ok) {
        loggedByServer = true;
      } else if (response.status !== 503) {
        return;
      }
    }

    if (!loggedByServer && db) {
      const actorRole = await resolveClientAuditRole(
        currentUser.uid,
        currentUser.email,
        currentUser.emailVerified,
      );
      await addDoc(collection(db, "auditLogs"), {
        actorUid: currentUser.uid,
        actorRole,
        action: cleanAction,
        entityType: cleanEntityType,
        entityId: cleanEntityId,
        summary: cleanSummary,
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Audit logging failure must not reverse a completed content action.
  }
}
