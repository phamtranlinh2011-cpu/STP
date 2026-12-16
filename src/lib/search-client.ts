import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";

export type SearchIndexCollection = "news" | "opportunities" | "tools" | "materials" | "forumPosts";
type TokenProvider = { getIdToken: () => Promise<string> } | null | undefined;

export async function syncSearchIndex(user: TokenProvider, collection: SearchIndexCollection, id: string): Promise<void> {
  if (!user || !id || id.length > 128) throw new Error("Search index update requires an authenticated user and document ID.");
  if (!(await isFirebaseAdminAvailable())) return;
  const token = await user.getIdToken();
  const response = await fetch("/api/search/index", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ collection, id }),
    cache: "no-store",
  });
  if (!response.ok) {
    if (response.status === 503) return;
    const payload = await response.json().catch(() => ({})) as { message?: string };
    throw new Error(payload.message || "Could not update search index.");
  }
}
