import { toTimestampMs } from "./sort-items.mjs";

export function parseDateValue(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "object") {
    if ("toDate" in value && typeof value.toDate === "function") {
      try {
        const date = value.toDate();
        return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
      } catch {
        return null;
      }
    }
    if ("toMillis" in value && typeof value.toMillis === "function") {
      const ms = value.toMillis();
      if (typeof ms === "number" && Number.isFinite(ms)) {
        const date = new Date(ms);
        return Number.isNaN(date.getTime()) ? null : date;
      }
      return null;
    }
    const rawSeconds =
      "seconds" in value && typeof value.seconds === "number"
        ? value.seconds
        : "_seconds" in value && typeof value._seconds === "number"
          ? value._seconds
          : null;
    if (rawSeconds !== null && Number.isFinite(rawSeconds)) {
      const rawNanos =
        "nanoseconds" in value && typeof value.nanoseconds === "number"
          ? value.nanoseconds
          : "_nanoseconds" in value && typeof value._nanoseconds === "number"
            ? value._nanoseconds
            : 0;
      const date = new Date(rawSeconds * 1000 + Math.floor(rawNanos / 1_000_000));
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

export function formatDateLabel(value, locale = "vi-VN") {
  const date = parseDateValue(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatDateTimeLabel(value, locale = "vi-VN") {
  const date = parseDateValue(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function buildCommentThreads(comments) {
  if (!Array.isArray(comments) || comments.length === 0) return [];
  const sorted = [...comments].sort((a, b) => toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt));
  const byId = new Map();
  for (const item of sorted) {
    if (item && typeof item.id === "string" && item.id) {
      byId.set(item.id, item);
    }
  }

  const resolveRootId = (comment) => {
    const visited = new Set();
    let current = comment;
    while (
      current &&
      typeof current.parentCommentId === "string" &&
      current.parentCommentId &&
      byId.has(current.parentCommentId) &&
      !visited.has(current.id)
    ) {
      visited.add(current.id);
      current = byId.get(current.parentCommentId);
    }
    return current?.id ?? comment.id;
  };

  const threads = [];
  const threadByRootId = new Map();

  for (const item of sorted) {
    if (!item || typeof item.id !== "string") continue;
    const hasParentInList =
      typeof item.parentCommentId === "string" &&
      item.parentCommentId.length > 0 &&
      byId.has(item.parentCommentId);

    if (!hasParentInList) {
      const thread = { comment: item, replies: [] };
      threads.push(thread);
      threadByRootId.set(item.id, thread);
    }
  }

  for (const item of sorted) {
    if (!item || typeof item.id !== "string") continue;
    const hasParentInList =
      typeof item.parentCommentId === "string" &&
      item.parentCommentId.length > 0 &&
      byId.has(item.parentCommentId);
    if (!hasParentInList) continue;

    const rootId = resolveRootId(item);
    const parentThread = threadByRootId.get(rootId);
    if (parentThread && rootId !== item.id) {
      parentThread.replies.push(item);
    } else if (!threadByRootId.has(item.id)) {
      const fallbackThread = { comment: item, replies: [] };
      threads.push(fallbackThread);
      threadByRootId.set(item.id, fallbackThread);
    }
  }

  return threads;
}
