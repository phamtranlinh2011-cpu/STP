import { NextResponse } from "next/server";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  isBootstrappedSuperAdminIdentity,
  isFallbackStudentId,
  isOfficialStudentVerifiedStatus,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { resolveEffectiveUserRank, toMillisOrNull } from "@/lib/redeem-code.mjs";

export const runtime = "nodejs";

export async function GET(request: Request) {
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
    const [adminSnap, actorSnap] = await Promise.all([
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("users").doc(decoded.uid).get(),
    ]);
    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    const hasSuperDoc = adminSnap.exists && adminSnap.get("role") === "super_admin";
    const actorAllowed = isBootstrappedSuper
      ? (!actorSnap.exists || actorSnap.get("status") !== "suspended")
      : (hasSuperDoc && actorSnap.exists && actorSnap.get("status") === "active");
    if (!actorAllowed) {
      return NextResponse.json({ message: "Only an active super administrator can list members." }, { status: 403 });
    }
    const url = new URL(request.url);
    const cursor = (url.searchParams.get("cursor") || "").trim();
    if (cursor && !/^[A-Za-z0-9_-]{1,128}$/.test(cursor)) {
      return NextResponse.json({ message: "Invalid pagination cursor." }, { status: 400 });
    }
    const rawLimit = Number(url.searchParams.get("limit") || "100");
    const pageLimit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(10, Math.floor(rawLimit))) : 100;

    let usersQuery = db.collection("users").orderBy("createdAt", "desc");
    if (cursor) {
      const cursorSnap = await db.collection("users").doc(cursor).get();
      if (cursorSnap.exists) {
        usersQuery = usersQuery.startAfter(cursorSnap);
      }
    }
    const usersSnap = await usersQuery.limit(pageLimit + 1).get();
    const hasMore = usersSnap.docs.length > pageLimit;
    const pageDocs = hasMore ? usersSnap.docs.slice(0, pageLimit) : usersSnap.docs;
    const nextCursor = hasMore && pageDocs.length > 0 ? pageDocs[pageDocs.length - 1].id : null;

    const privateRefs = pageDocs.map((userDoc) => db.collection("privateUsers").doc(userDoc.id));
    const privateByUid = new Map<string, DocumentSnapshot>();
    for (let i = 0; i < privateRefs.length; i += 100) {
      const chunk = privateRefs.slice(i, i + 100);
      if (chunk.length === 0) continue;
      const snaps = await db.getAll(...chunk);
      for (const snap of snaps) {
        privateByUid.set(snap.id, snap);
      }
    }
    const users = pageDocs.map((user) => {
      const data = user.data();
      const privateSnap = privateByUid.get(user.id);
      const rawStudentId = typeof privateSnap?.get("studentId") === "string" ? String(privateSnap.get("studentId")).trim() : "";
      const verificationStatus = typeof privateSnap?.get("verificationStatus") === "string" ? String(privateSnap.get("verificationStatus")) : "pending";
      return {
        uid: user.id,
        email: typeof privateSnap?.get("email") === "string" ? String(privateSnap.get("email")) : "",
        fullName: typeof data.fullName === "string" ? data.fullName : "",
        username: typeof data.username === "string" ? data.username : "",
        memberId: typeof data.memberId === "string" ? data.memberId : "",
        role: typeof data.role === "string" ? data.role : "member",
        status: typeof data.status === "string" ? data.status : "unknown",
        rank: resolveEffectiveUserRank(data.rank, data.premiumExpiresAt),
        premiumExpiresAt: (() => {
          const ms = toMillisOrNull(data.premiumExpiresAt);
          return ms === null ? null : new Date(ms).toISOString();
        })(),
        studentIdMasked: typeof data.studentIdMasked === "string" ? data.studentIdMasked : "",
        verificationStatus,
        studentVerified: data.studentVerified === true || isOfficialStudentVerifiedStatus(verificationStatus),
        hasSelfDeclaredStudentId: rawStudentId.length >= 5 && !isFallbackStudentId(rawStudentId),
        createdAt: data.createdAt && typeof data.createdAt.toDate === "function" ? data.createdAt.toDate().toISOString() : null,
      };
    });
    return NextResponse.json({ users, hasMore, nextCursor }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Unable to load member accounts." }, { status: 400 });
  }
}
