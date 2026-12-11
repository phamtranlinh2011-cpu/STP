"use client";

import { doc, getDoc, type Firestore } from "firebase/firestore";
import { useEffect, useRef } from "react";

type Identified = { id: string };

export async function includeSearchTarget<T extends Identified>(database: Firestore, collectionName: string, items: T[]): Promise<T[]> {
  if (typeof window === "undefined" || !window.location.hash) return items;
  let id = "";
  try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return items; }
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || items.some(item => item.id === id)) return items;
  const snapshot = await getDoc(doc(database, collectionName, id));
  if (!snapshot.exists() || snapshot.get("status") !== "published") return items;
  return [{ id: snapshot.id, ...snapshot.data() } as T, ...items];
}

export function getHashTargetPage<T extends Identified>(items: readonly T[], pageSize: number): number | null {
  if (typeof window === "undefined" || !window.location.hash || pageSize <= 0) return null;
  let id = "";
  try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return null; }
  if (!id) return null;
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return null;
  return Math.floor(index / pageSize) + 1;
}

export function useSearchTargetHighlight(items: readonly Identified[]) {
  const handled = useRef("");
  useEffect(() => {
    if (typeof window === "undefined" || !window.location.hash) return;
    let id = "";
    try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
    if (!id || handled.current === id || !items.some(item => item.id === id)) return;
    const timer = window.setTimeout(() => {
      const target = document.getElementById(id);
      if (!target) return;
      handled.current = id;
      target.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      target.classList.add("search-target-highlight");
      window.setTimeout(() => target.classList.remove("search-target-highlight"), 2200);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [items]);
}
