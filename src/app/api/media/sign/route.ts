import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { signStoragePath, storagePathFromValue } from "@/lib/media-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Media service is not configured." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    const account = await adminAuth().getUser(decoded.uid);
    if (account.disabled) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    const db = adminDb();
    const [viewer, privateViewer, admin] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
    ]);
    const isAdmin = (admin.exists && ["admin", "super_admin"].includes(String(admin.get("role"))))
      || isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    if (!viewer.exists || viewer.get("status") !== "active" || (!isAdmin && !isActivePrivateUserData(privateViewer.data()))) {
      return NextResponse.json({ message: "Account is not active." }, { status: 403 });
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 12_288) return NextResponse.json({ message: "Payload too large." }, { status: 413 });
    const body = JSON.parse(raw) as { postIds?: unknown; opportunityIds?: unknown; includeSelfAvatar?: unknown };
    const postIds = Array.isArray(body.postIds) ? body.postIds.filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id)).slice(0, 30) : [];
    const opportunityIds = Array.isArray(body.opportunityIds) ? body.opportunityIds.filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id)).slice(0, 30) : [];
    const includeSelfAvatar = body.includeSelfAvatar === true;
    const usageRef = db.collection("mediaSignUsage").doc(decoded.uid);
    const now = Date.now();
    const requestCost = Math.max(1, postIds.length + opportunityIds.length + (includeSelfAvatar ? 1 : 0));
    const allowed = await db.runTransaction(async transaction => {
      const current = await transaction.get(usageRef);
      const started = Number(current.get("windowStartedAt") || 0);
      const count = started > 0 && now - started < 60_000 ? Number(current.get("count") || 0) : 0;
      if (count + requestCost > 120) return false;
      transaction.set(usageRef, { uid: decoded.uid, windowStartedAt: count ? started : now, count: count + requestCost, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return true;
    });
    if (!allowed) return NextResponse.json({ message: "Too many media requests. Try again shortly." }, { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } });
    const rawSelfAvatar = includeSelfAvatar ? String(viewer.get("avatarUrl") || "").trim() : "";
    const selfAvatarPath = includeSelfAvatar ? storagePathFromValue(rawSelfAvatar) : null;
    const [results, oppResults, selfAvatarUrl] = await Promise.all([
      Promise.all(postIds.map(async postId => {
        const snap = await db.collection("forumPosts").doc(postId).get();
        if (!snap.exists || snap.get("status") !== "published") return null;
        const authorId = String(snap.get("authorId") || "");
        const path = storagePathFromValue(snap.get("imagePath") || snap.get("imageUrl"));
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(authorId) || !path || !path.startsWith(`forum-images/${authorId}/`)) return null;
        const signedUrl = await signStoragePath(path);
        return signedUrl ? { postId, signedUrl } : null;
      })),
      Promise.all(opportunityIds.map(async opportunityId => {
        const snap = await db.collection("opportunities").doc(opportunityId).get();
        if (!snap.exists || (!isAdmin && snap.get("status") !== "published")) return null;
        const path = storagePathFromValue(snap.get("imagePath") || snap.get("imageUrl"));
        if (!path || !path.startsWith("opportunity-images/")) return null;
        const signedUrl = await signStoragePath(path);
        return signedUrl ? { opportunityId, signedUrl } : null;
      })),
      includeSelfAvatar && selfAvatarPath && selfAvatarPath.startsWith(`avatars/${decoded.uid}/`)
        ? signStoragePath(selfAvatarPath)
        : Promise.resolve(null),
    ]);
    return NextResponse.json(
      {
        signed: results.filter(Boolean),
        signedOpportunities: oppResults.filter(Boolean),
        ...(includeSelfAvatar ? { selfAvatarUrl: selfAvatarUrl || null } : {}),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ message: "Unable to sign media URLs." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
