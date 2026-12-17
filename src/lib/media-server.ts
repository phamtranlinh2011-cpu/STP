import { adminStorageBucket } from "@/lib/firebase/admin";

export function storagePathFromValue(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  const pathPattern = /^(avatars|profile-covers|forum-images|opportunity-images|news-images|attachments)\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/;
  if (pathPattern.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (!["firebasestorage.googleapis.com", "storage.googleapis.com"].includes(url.hostname)) return null;
    const firebaseMatch = url.pathname.match(/\/o\/([^/]+)$/);
    if (firebaseMatch) {
      const decoded = decodeURIComponent(firebaseMatch[1]);
      return pathPattern.test(decoded) ? decoded : null;
    }
    if (url.hostname === "storage.googleapis.com") {
      const gcsMatch = url.pathname.match(/^\/[^/]+\/(.+)$/);
      if (gcsMatch) {
        const decoded = decodeURIComponent(gcsMatch[1]);
        return pathPattern.test(decoded) ? decoded : null;
      }
    }
    return null;
  } catch { return null; }
}

export async function signStoragePath(path: string): Promise<string | null> {
  if (!/^(avatars|profile-covers|forum-images|opportunity-images|news-images|attachments)\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/.test(path)) return null;
  try {
    const [exists] = await adminStorageBucket().file(path).exists();
    if (!exists) return null;
    const [url] = await adminStorageBucket().file(path).getSignedUrl({ action: "read", version: "v4", expires: Date.now() + 10 * 60 * 1000 });
    return url;
  } catch { return null; }
}
