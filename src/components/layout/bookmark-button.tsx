"use client";

import { useEffect, useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";

type BookmarkType = "news" | "opportunity" | "tool" | "material" | "forumPost";

export function BookmarkButton({ itemId, itemType, title, path, category }: { itemId: string; itemType: BookmarkType; title: string; path: string; category?: string }) {
  const { user, locale } = useApp();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [known, setKnown] = useState(false);

  useEffect(() => {
    let active = true;
    async function check() {
      if (!db || !user) { setKnown(true); setSaved(false); return; }
      try {
        const id = `${user.uid}_${itemType}_${itemId}`;
        const snap = await getDoc(doc(db, "bookmarks", id));
        if (active) setSaved(snap.exists());
      } catch {
        if (active) setSaved(false);
      } finally {
        if (active) setKnown(true);
      }
    }
    void check();
    return () => { active = false; };
  }, [itemId, itemType, user]);

  async function toggle() {
    if (!user || !db || busy) return;
    setBusy(true);
    try {
      const id = `${user.uid}_${itemType}_${itemId}`;
      const bookmarkRef = doc(db, "bookmarks", id);
      const existing = await getDoc(bookmarkRef);
      if (existing.exists()) {
        await deleteDoc(bookmarkRef);
        setSaved(false);
      } else {
        await setDoc(bookmarkRef, { uid: user.uid, itemId, itemType, title: title.slice(0, 160), path, ...(category ? { category: category.slice(0, 60) } : {}), createdAt: serverTimestamp() });
        setSaved(true);
      }
      setKnown(true);
    } catch {
      // Keep the current display state when Firestore denies the operation.
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;
  return <button type="button" className={`btn forum-state-btn ${saved ? "is-active is-saved" : "btn-outline"}`} onClick={() => void toggle()} disabled={busy || !known} aria-pressed={saved} aria-label={saved ? (locale === "en" ? "Remove bookmark" : "Bỏ lưu") : (locale === "en" ? "Save item" : "Lưu mục này")} title={saved ? (locale === "en" ? "Saved" : "Đã lưu") : (locale === "en" ? "Save" : "Lưu")} style={{ minHeight: 30, padding: "0 10px", fontSize: 11 }}>
    {saved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
    {saved ? (locale === "en" ? "Saved" : "Đã lưu") : (locale === "en" ? "Save" : "Lưu")}
  </button>;
}
