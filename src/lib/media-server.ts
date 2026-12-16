import { adminStorageBucket } from "@/lib/firebase/admin";

export function storagePathFromValue(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  if (/^(avatars|profile-covers|forum-images|opportunity-images|news-images|attachments)\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (!["firebasestorage.googleapis.com", "storage.googleapis.com"].includes(url.hostname)) return null;
    const match = url.pathname.match(/\/o\/([^/]+)$/);
    if (!match) return null;
    const decoded = decodeURIComponent(match[1]);
    return /^(avatars|profile-covers|forum-images|opportunity-images|news-images|attachments)\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/.test(decoded) ? decoded : null;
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
