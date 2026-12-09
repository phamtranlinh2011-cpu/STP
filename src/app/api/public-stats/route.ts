import { NextResponse } from "next/server";
import { adminDb, hasAdminCredentials } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function GET() {
  if (!hasAdminCredentials) {
    return NextResponse.json(
      { members: null, posts: null, news: null, opportunities: null, source: "client" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
  try {
    const db = adminDb();
    const [members, posts, news, opportunities] = await Promise.all([
      db.collection("users").where("status", "==", "active").count().get(),
      db.collection("forumPosts").where("status", "==", "published").count().get(),
      db.collection("news").where("status", "==", "published").count().get(),
      db.collection("opportunities").where("status", "==", "published").count().get(),
    ]);
    return NextResponse.json(
      {
        members: members.data().count,
        posts: posts.data().count,
        news: news.data().count,
        opportunities: opportunities.data().count,
        source: "admin",
      },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
    );
  } catch {
    return NextResponse.json(
      { members: null, posts: null, news: null, opportunities: null, source: "client" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}
