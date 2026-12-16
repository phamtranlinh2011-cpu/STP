import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { buildSearchTokens } from "@/lib/search-index.mjs";
import { stripInlineFormatTags } from "@/lib/rich-text.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
const SOURCES = {
  news: ["title", "summary", "category"],
  opportunities: ["title", "summary", "details", "category", "reward"],
  tools: ["title", "summary", "description", "category"],
  materials: ["title", "summary", "category", "format", "subject", "courseCode"],
  forumPosts: ["title", "content", "category"],
} as const;

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Search indexing is not configured." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Sign in to update the search index." }, { status: 401 });
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return NextResponse.json({ message: "Request is too large." }, { status: 413 });
    const body = JSON.parse(raw) as { collection?: unknown; id?: unknown };
    if (typeof body.collection !== "string" || !Object.prototype.hasOwnProperty.call(SOURCES, body.collection) || typeof body.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(body.id)) {
      return NextResponse.json({ message: "Invalid collection or document ID." }, { status: 400 });
    }
    const collection = body.collection as keyof typeof SOURCES;
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Account is not eligible." }, { status: 403 });
    const auth = adminAuth();
    const account = await auth.getUser(decoded.uid);
    if (account.disabled) return NextResponse.json({ message: "Account is disabled." }, { status: 403 });
    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "search-index", { limit: 25, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Search index updates are rate limited. Please retry shortly." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const [user, privateUser, admin] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
    ]);
    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    const isAdmin = (admin.exists && ["admin", "super_admin"].includes(String(admin.get("role")))) || isBootstrappedSuper;
    const actorAllowed = isBootstrappedSuper
      ? (!user.exists || user.get("status") !== "suspended")
      : (user.exists && user.get("status") === "active" && (isAdmin || isActivePrivateUserData(privateUser.data())));
    if (!actorAllowed) {
      return NextResponse.json({ message: "An active verified member account is required." }, { status: 403 });
    }
    const ref = db.collection(collection).doc(body.id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return NextResponse.json({ message: "Content was not found." }, { status: 404 });
    const data = snapshot.data() || {};
    if (!isAdmin && !((collection === "forumPosts" || collection === "materials") && data.authorId === decoded.uid)) {
      return NextResponse.json({ message: "You cannot index this content." }, { status: 403 });
    }
    const fields = SOURCES[collection];
    const values = fields.map(field => typeof data[field] === "string" ? stripInlineFormatTags(data[field]) : "");
    await ref.update({ searchTokens: buildSearchTokens(...values), searchIndexedAt: FieldValue.serverTimestamp() });
    return NextResponse.json({ ok: true, indexed: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Unable to update search index." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
