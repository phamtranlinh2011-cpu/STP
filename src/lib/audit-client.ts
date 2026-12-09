import { auth } from "@/lib/firebase/client";

export async function logAdminAction(action: string, entityType: string, entityId: string, summary: string): Promise<void> {
  const currentUser = auth?.currentUser;
  if (!currentUser) return;
  try {
    const token = await currentUser.getIdToken();
    await fetch("/api/admin/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, entityType, entityId, summary }),
      cache: "no-store",
    });
  } catch {
    // Audit logging failure must not reverse a completed content action.
  }
}
