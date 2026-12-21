import { NextResponse } from "next/server";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { resolveGroqConfig } from "@/lib/groq/server";
import { isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const [adminSnap, accountSnap] = await Promise.all([db.collection("admins").doc(decoded.uid).get(), db.collection("users").doc(decoded.uid).get()]);
    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    const hasAdminDoc = adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role")));
    const actorAllowed = isBootstrappedSuper
      ? (!accountSnap.exists || accountSnap.get("status") !== "suspended")
      : (hasAdminDoc && accountSnap.exists && accountSnap.get("status") === "active");
    if (!actorAllowed) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    const names = ["users", "forumPosts", "news", "opportunities", "tools", "materials", "reports", "notifications", "auditLogs"];
    const [counts, groqConfig] = await Promise.all([
      Promise.all(names.map(async (name) => {
        const snapshot = await db.collection(name).count().get();
        return [name, snapshot.data().count] as const;
      })),
      resolveGroqConfig(db),
    ]);
    return NextResponse.json(
      {
        generatedAt: new Date().toISOString(),
        collections: Object.fromEntries(counts),
        configuration: {
          firebaseAdmin: true,
          groq: groqConfig.configured,
          groqSource: groqConfig.source,
          groqModel: groqConfig.model,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ message: "Unable to collect monitoring metrics." }, { status: 400 });
  }
}
