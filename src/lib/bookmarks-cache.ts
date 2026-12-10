import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";

export type CachedBookmarkEntry = {
  id: string;
  itemId: string;
  itemType: string;
  title: string;
  path: string;
  category?: string;
};

type CacheRecord = {
  uid: string;
  fetchedAt: number;
  entries: Map<string, CachedBookmarkEntry>;
};

const CACHE_TTL_MS = 60_000;
let cache: CacheRecord | null = null;
let inFlight: { uid: string; promise: Promise<Map<string, CachedBookmarkEntry>> } | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

export function subscribeBookmarkCache(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readCachedBookmarkIds(uid?: string | null): Map<string, CachedBookmarkEntry> | null {
  if (!uid || !cache || cache.uid !== uid) return null;
  if (Date.now() - cache.fetchedAt > CACHE_TTL_MS) return null;
  return cache.entries;
}

export async function loadUserBookmarksMap(uid: string, force = false): Promise<Map<string, CachedBookmarkEntry>> {
  if (!db || !uid) return new Map();
  if (!force) {
    const fresh = readCachedBookmarkIds(uid);
    if (fresh) return fresh;
  }
  if (inFlight && inFlight.uid === uid) return inFlight.promise;

  let promise: Promise<Map<string, CachedBookmarkEntry>> | null = null;
  promise = (async () => {
    try {
      const snap = await getDocs(query(collection(db!, "bookmarks"), where("uid", "==", uid), limit(100)));
      const entries = new Map<string, CachedBookmarkEntry>();
      snap.docs.forEach((entry) => {
        const data = entry.data();
        entries.set(entry.id, {
          id: entry.id,
          itemId: String(data.itemId || ""),
          itemType: String(data.itemType || ""),
          title: String(data.title || ""),
          path: String(data.path || "/"),
          ...(typeof data.category === "string" && data.category ? { category: data.category } : {}),
        });
      });
      cache = { uid, fetchedAt: Date.now(), entries };
      notifyListeners();
      return entries;
    } catch {
      return cache?.uid === uid ? cache.entries : new Map<string, CachedBookmarkEntry>();
    } finally {
      if (inFlight && inFlight.promise === promise) inFlight = null;
    }
  })();

  inFlight = { uid, promise };
  return promise;
}

export function setBookmarkCacheEntry(uid: string, id: string, entry: CachedBookmarkEntry | null) {
  if (!cache || cache.uid !== uid) {
    cache = { uid, fetchedAt: Date.now(), entries: new Map() };
  }
  const next = new Map(cache.entries);
  if (entry) next.set(id, entry);
  else next.delete(id);
  cache = { uid, fetchedAt: Date.now(), entries: next };
  notifyListeners();
}
