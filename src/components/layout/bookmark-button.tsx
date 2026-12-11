"use client";

import { useEffect, useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { ensureVerifiedMemberActor } from "@/lib/firebase/onboarding";
import {
  loadUserBookmarksMap,
  readCachedBookmarkIds,
  setBookmarkCacheEntry,
  subscribeBookmarkCache,
} from "@/lib/bookmarks-cache";

type BookmarkType = "news" | "opportunity" | "tool" | "material" | "forumPost";

export function BookmarkButton({ itemId, itemType, title, path, category }: { itemId: string; itemType: BookmarkType; title: string; path: string; category?: string }) {
  const { user, accountReady, locale } = useApp();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [known, setKnown] = useState(false);

  const uid = user?.emailVerified ? user.uid : null;
  const bookmarkId = uid ? `${uid}_${itemType}_${itemId}` : "";

  useEffect(() => {
    let active = true;
    if (!db || !uid || !bookmarkId) {
      Promise.resolve().then(() => {
        if (!active) return;
        setSaved(false);
        setKnown(true);
      });
      return () => { active = false; };
    }
    if (!accountReady) {
      return () => { active = false; };
    }

    const syncFromCache = () => {
      const cached = readCachedBookmarkIds(uid);
      if (!cached || !active) return false;
      setSaved(cached.has(bookmarkId));
      setKnown(true);
      return true;
    };

    const unsubscribe = subscribeBookmarkCache(() => {
      syncFromCache();
    });

    if (!syncFromCache()) {
      void loadUserBookmarksMap(uid).then((entries) => {
        if (!active) return;
        setSaved(entries.has(bookmarkId));
        setKnown(true);
      });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid, bookmarkId, accountReady]);

  async function toggle() {
    if (!user || !db || busy || !bookmarkId) return;
    const database = db;
    const currentUser = user;
    setBusy(true);

    const runMutation = async () => {
      const bookmarkRef = doc(database, "bookmarks", bookmarkId);
      if (saved) {
        await deleteDoc(bookmarkRef);
        setSaved(false);
        setBookmarkCacheEntry(currentUser.uid, bookmarkId, null);
      } else {
        const cleanTitle = title.trim().slice(0, 160) || "STP";
        const cleanCategory = category ? category.trim().slice(0, 60) || undefined : undefined;
        await setDoc(bookmarkRef, {
          uid: currentUser.uid,
          itemId,
          itemType,
          title: cleanTitle,
          path,
          ...(cleanCategory ? { category: cleanCategory } : {}),
          createdAt: serverTimestamp(),
        });
        setSaved(true);
        setBookmarkCacheEntry(currentUser.uid, bookmarkId, {
          id: bookmarkId,
          itemId,
          itemType,
          title: cleanTitle,
          path,
          ...(cleanCategory ? { category: cleanCategory } : {}),
        });
      }
      setKnown(true);
    };

    try {
      await runMutation();
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code || "") : "";
      const isPermissionDenied =
        code === "permission-denied"
        || code === "firestore/permission-denied"
        || (error instanceof Error && /permission|insufficient/i.test(error.message));
      if (isPermissionDenied) {
        try {
          await ensureVerifiedMemberActor(database, currentUser, locale === "en", { requireMemberId: false });
          await runMutation();
        } catch {
          // Keep current state if still denied after repair attempt.
        }
      }
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;
  const emailUnverified = !user.emailVerified;
  return <button type="button" className={`btn forum-state-btn ${saved ? "is-active is-saved" : "btn-outline"}`} onClick={() => void toggle()} disabled={busy || !known || emailUnverified} aria-pressed={saved} aria-label={emailUnverified ? (locale === "en" ? "Verify your email to save items" : "Xác minh email để lưu mục này") : saved ? (locale === "en" ? "Remove bookmark" : "Bỏ lưu") : (locale === "en" ? "Save item" : "Lưu mục này")} title={emailUnverified ? (locale === "en" ? "Verify your email to save items" : "Xác minh email để lưu mục này") : saved ? (locale === "en" ? "Saved" : "Đã lưu") : (locale === "en" ? "Save" : "Lưu")} style={{ minHeight: 30, padding: "0 10px", fontSize: 11 }}>
    {saved ? <BookmarkCheck size={14} aria-hidden="true" /> : <Bookmark size={14} aria-hidden="true" />}
    {saved ? (locale === "en" ? "Saved" : "Đã lưu") : (locale === "en" ? "Save" : "Lưu")}
  </button>;
}
