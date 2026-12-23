"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bookmark, BookmarkCheck, Crown, X } from "lucide-react";
import { deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { BOOKMARK_LIMITS, getBookmarkLimitForRank } from "@/lib/firebase/onboarding-helpers.mjs";
import {
  loadUserBookmarksMap,
  readCachedBookmarkIds,
  setBookmarkCacheEntry,
  subscribeBookmarkCache,
} from "@/lib/bookmarks-cache";

type BookmarkType = "news" | "opportunity" | "tool" | "material" | "forumPost";

export function BookmarkButton({ itemId, itemType, title, path, category }: { itemId: string; itemType: BookmarkType; title: string; path: string; category?: string }) {
  const { user, accountReady, locale, userRank } = useApp();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [known, setKnown] = useState(false);
  const [limitModalOpen, setLimitModalOpen] = useState(false);
  const [actionError, setActionError] = useState("");
  const isEn = locale === "en";
  const maxBookmarks = getBookmarkLimitForRank(userRank);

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

  useEffect(() => {
    if (!limitModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLimitModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [limitModalOpen]);

  async function toggle() {
    if (!user || busy || !bookmarkId) return;
    const currentUser = user;
    setBusy(true);
    setActionError("");

    try {
      const useServerApi = await isFirebaseAdminAvailable();
      const token = useServerApi ? await currentUser.getIdToken() : "";
      if (saved) {
        let response: Response | null = null;
        if (useServerApi) {
          response = await fetch(`/api/bookmarks?id=${encodeURIComponent(bookmarkId)}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          });
        }
        if ((!response || response.status === 503) && db) {
          await deleteDoc(doc(db, "bookmarks", bookmarkId));
        } else if (response && !response.ok && response.status !== 404) {
          const payload = (await response.json().catch(() => null)) as { message?: string } | null;
          throw new Error(payload?.message || (isEn ? "Unable to remove bookmark." : "Không thể bỏ lưu mục này."));
        }
        setSaved(false);
        setBookmarkCacheEntry(currentUser.uid, bookmarkId, null);
      } else {
        let existingEntries = readCachedBookmarkIds(currentUser.uid);
        if (!existingEntries || (!existingEntries.has(bookmarkId) && existingEntries.size >= maxBookmarks)) {
          existingEntries = await loadUserBookmarksMap(currentUser.uid, true);
        }
        if (!existingEntries.has(bookmarkId) && existingEntries.size >= maxBookmarks) {
          setLimitModalOpen(true);
          return;
        }
        const cleanTitle = title.trim().slice(0, 160) || "STP";
        const cleanCategory = category ? category.trim().slice(0, 60) || undefined : undefined;
        let response: Response | null = null;
        if (useServerApi) {
          response = await fetch("/api/bookmarks", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              itemId,
              itemType,
              title: cleanTitle,
              path,
              ...(cleanCategory ? { category: cleanCategory } : {}),
            }),
            cache: "no-store",
          });
        }
        if ((!response || response.status === 503) && db) {
          await setDoc(doc(db, "bookmarks", bookmarkId), {
            uid: currentUser.uid,
            itemId,
            itemType,
            title: cleanTitle,
            path,
            ...(cleanCategory ? { category: cleanCategory } : {}),
            createdAt: serverTimestamp(),
          });
        } else if (response) {
          const payload = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
          if (response.status === 403 && payload?.code === "BOOKMARK_LIMIT_REACHED") {
            void loadUserBookmarksMap(currentUser.uid, true);
            setLimitModalOpen(true);
            return;
          }
          if (!response.ok) {
            throw new Error(payload?.message || (isEn ? "Unable to save bookmark." : "Không thể lưu mục này."));
          }
        } else {
          throw new Error(isEn ? "Unable to save bookmark." : "Không thể lưu mục này.");
        }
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
    } catch (error) {
      setActionError(
        error instanceof Error && error.message
          ? error.message
          : (isEn ? "Unable to update bookmark." : "Không thể cập nhật mục đã lưu."),
      );
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;
  const emailUnverified = !user.emailVerified;
  return <>
    <button type="button" className={`btn forum-state-btn ${saved ? "is-active is-saved" : "btn-outline"}`} onClick={() => void toggle()} disabled={busy || !known || emailUnverified} aria-pressed={saved} aria-label={emailUnverified ? (isEn ? "Verify your email to save items" : "Xác minh email để lưu mục này") : saved ? (isEn ? "Remove bookmark" : "Bỏ lưu") : (isEn ? "Save item" : "Lưu mục này")} title={actionError || (emailUnverified ? (isEn ? "Verify your email to save items" : "Xác minh email để lưu mục này") : saved ? (isEn ? "Saved" : "Đã lưu") : (isEn ? "Save" : "Lưu"))} style={{ minHeight: 30, padding: "0 10px", fontSize: 11 }}>
      {saved ? <BookmarkCheck size={14} aria-hidden="true" /> : <Bookmark size={14} aria-hidden="true" />}
      {saved ? (isEn ? "Saved" : "Đã lưu") : (isEn ? "Save" : "Lưu")}
    </button>
    {actionError && <span className="muted" role="status" style={{ fontSize: 11 }}>{actionError}</span>}
    {limitModalOpen && (
      <div className="forum-modal-backdrop" role="presentation" onClick={() => setLimitModalOpen(false)}>
        <section
          className="forum-composer-modal confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`bookmark-limit-title-${itemId}`}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="forum-composer-head">
            <div>
              <h2 id={`bookmark-limit-title-${itemId}`}>
                {isEn ? "Saved library limit reached" : "Kho đã lưu đã đạt giới hạn"}
              </h2>
              <p>
                {userRank === "premium"
                  ? (isEn ? `Premium plan (${BOOKMARK_LIMITS.premium} items)` : `Gói Premium (${BOOKMARK_LIMITS.premium} mục)`)
                  : (isEn ? `Free plan (${BOOKMARK_LIMITS.free} items)` : `Gói Free (${BOOKMARK_LIMITS.free} mục)`)}
              </p>
            </div>
            <button type="button" className="forum-modal-close" onClick={() => setLimitModalOpen(false)} aria-label={isEn ? "Close" : "Đóng"}>
              <X size={15} />
            </button>
          </div>
          <div className="confirm-modal-body">
            <p className="confirm-modal-desc">
              {userRank === "premium"
                ? (isEn
                  ? `Your Premium saved library already has ${BOOKMARK_LIMITS.premium} items. Remove an older item in Saved to add a new one.`
                  : `Kho lưu trữ Premium đã đạt tối đa ${BOOKMARK_LIMITS.premium} mục. Hãy bỏ lưu bớt mục cũ trong trang Đã lưu để thêm mục mới.`)
                : (isEn
                  ? `Free accounts can save up to ${BOOKMARK_LIMITS.free} items. Upgrade to Premium (15,000 VND/month) to expand your saved library to ${BOOKMARK_LIMITS.premium} items.`
                  : `Tài khoản Free chỉ được lưu tối đa ${BOOKMARK_LIMITS.free} mục. Nâng cấp lên Premium (15.000 đ/tháng) để mở rộng kho lưu trữ từ ${BOOKMARK_LIMITS.free} lên ${BOOKMARK_LIMITS.premium} mục.`)}
            </p>
            <div className="forum-composer-actions">
              <Link href="/bookmarks" className="btn btn-outline" onClick={() => setLimitModalOpen(false)}>
                {isEn ? "Manage saved" : "Quản lý mục đã lưu"}
              </Link>
              {userRank !== "premium" ? (
                <Link href="/upgrade" className="btn btn-primary" onClick={() => setLimitModalOpen(false)}>
                  <Crown size={14} aria-hidden="true" />
                  {isEn ? "Upgrade to Premium" : "Nâng cấp Premium"}
                </Link>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => setLimitModalOpen(false)}>
                  {isEn ? "Close" : "Đóng"}
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    )}
  </>;
}
