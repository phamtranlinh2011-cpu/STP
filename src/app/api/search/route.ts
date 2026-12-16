import { NextResponse } from "next/server";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { normalizeSearchText, querySearchTerms } from "@/lib/search-index.mjs";
import { stripInlineFormatTags } from "@/lib/rich-text.mjs";

export const runtime = "nodejs";

const SOURCES = [
  { name: "news", path: "/news", label: "News", fields: ["title", "summary", "category"] },
  { name: "opportunities", path: "/opportunities", label: "Opportunities", fields: ["title", "summary", "details", "category", "reward"] },
  { name: "tools", path: "/tools", label: "Tools", fields: ["title", "summary", "description", "category"] },
  { name: "materials", path: "/materials", label: "Materials", fields: ["title", "summary", "category", "subject", "courseCode"] },
  { name: "forumPosts", path: "/forum", label: "Forum", fields: ["title", "content", "category"] },
] as const;

function valueOf(data: Record<string, unknown>, keys: readonly string[]) {
  return keys.map(key => typeof data[key] === "string" ? stripInlineFormatTags(String(data[key])) : "").join(" ");
}
function timestampIso(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("toDate" in value) || typeof (value as { toDate?: unknown }).toDate !== "function") return null;
  try { return (value as { toDate: () => Date }).toDate().toISOString(); } catch { return null; }
}

export async function GET(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Global Search service is not configured." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Sign in to search STP." }, { status: 401 });
  const url = new URL(request.url);
  const term = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const terms = querySearchTerms(term);
  if (terms.length === 0 || term.length < 2) return NextResponse.json({ results: [], indexed: true }, { headers: { "Cache-Control": "no-store" } });
  if (terms.length > 10) return NextResponse.json({ message: "Please use at most 10 search terms." }, { status: 400 });

  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Account is not eligible to search." }, { status: 403 });
    const account = await adminAuth().getUser(decoded.uid);
    if (account.disabled) return NextResponse.json({ message: "Account is disabled." }, { status: 403 });
    const db = adminDb();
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
      return NextResponse.json({ message: "Member profile is not active." }, { status: 403 });
    }

    const usageRef = db.collection("searchUsage").doc(decoded.uid);
    const now = Date.now();
    const allowed = await db.runTransaction(async transaction => {
      const current = await transaction.get(usageRef);
      const started = Number(current.get("windowStartedAt") || 0);
      const count = started > 0 && now - started < 60_000 ? Number(current.get("count") || 0) : 0;
      if (count >= 15) return false;
      transaction.set(usageRef, { uid: decoded.uid, windowStartedAt: count ? started : now, count: count + 1, updatedAt: new Date(now), expiresAt: new Date(now + 24 * 60 * 60 * 1000) }, { merge: true });
      return true;
    });
    if (!allowed) return NextResponse.json({ message: "Search rate limit reached. Try again shortly.", code: "RATE_LIMITED" }, { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } });

    const normalizedQuery = normalizeSearchText(term);
    const results = await Promise.all(SOURCES.map(async source => {
      const snapshot = await db.collection(source.name).where("searchTokens", "array-contains-any", terms).limit(30).get();
      return snapshot.docs.flatMap(document => {
        const data = document.data() as Record<string, unknown>;
        if (data.status !== "published") return [];
        const searchable = normalizeSearchText(valueOf(data, source.fields));
        if (!terms.every(word => searchable.includes(word))) return [];
        const title = typeof data.title === "string" ? data.title : "";
        const summary = typeof data.summary === "string" ? data.summary : typeof data.content === "string" ? data.content : typeof data.description === "string" ? data.description : "";
        const titleNormalized = normalizeSearchText(title);
        const score = (titleNormalized === normalizedQuery ? 100 : titleNormalized.includes(normalizedQuery) ? 60 : 0)
          + terms.reduce((total, word) => total + (titleNormalized.includes(word) ? 8 : 0), 0);
        return [{ id: document.id, title, summary: summary.slice(0, 360), category: typeof data.category === "string" ? data.category : "", type: source.label, path: source.path, score, createdAt: timestampIso(data.publishedAt) || timestampIso(data.createdAt) }];
      });
    }));
    const flattened = results.flat().sort((a, b) => b.score - a.score || String(b.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, 30);
    return NextResponse.json({ results: flattened, indexed: true, query: term }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Unable to search STP content. Please retry." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
