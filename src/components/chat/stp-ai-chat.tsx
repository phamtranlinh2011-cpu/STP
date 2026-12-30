"use client";

import Link from "next/link";
import { KeyboardEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  BotMessageSquare,
  Crown,
  ExternalLink,
  Globe,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useApp } from "@/components/providers/app-provider";
import { auth } from "@/lib/firebase/client";
import { AI_DAILY_LIMIT_FREE } from "@/lib/firebase/onboarding-helpers.mjs";

type GroundingSource = {
  title: string;
  uri: string;
};

type ChatMessage = {
  id: string;
  role: "user" | "model";
  text: string;
  sources?: GroundingSource[];
  ephemeral?: boolean;
};

type UsageInfo = {
  used: number;
  limit: number | null;
  remaining: number | null;
};

const SUGGESTIONS = {
  vi: [
    "tui được mấy điểm rồi",
    "làm sao kéo điểm rèn luyện",
    "bạn là ai z",
  ],
  en: [
    "what's my DRL score",
    "how to boost training points",
    "who are you",
  ],
} as const;

const CHAT_STORAGE_PREFIX = "stp_ai_chat_v1_";
const BATCH_DEBOUNCE_MS = 1_500;
const MAX_STORED_MESSAGES = 40;

function splitModelBubbles(text: string): string[] {
  const parts = text
    .split("||")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length <= 1) return [text.trim()].filter(Boolean);
  if (parts.length <= 3) return parts;
  return [parts[0], parts[1], parts.slice(2).join(" ")];
}

function computeBubbleDelayMs(bubbleText: string): number {
  const scaled = 450 + bubbleText.length * 12;
  return Math.min(1_500, Math.max(500, scaled));
}

function readStoredChat(uid: string): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(`${CHAT_STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const restored: ChatMessage[] = [];
    for (const item of parsed.slice(-MAX_STORED_MESSAGES)) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Partial<ChatMessage>;
      if (obj.role !== "user" && obj.role !== "model") continue;
      if (typeof obj.text !== "string" || !obj.text.trim()) continue;
      restored.push({
        id: typeof obj.id === "string" && obj.id ? obj.id : `r-${restored.length}`,
        role: obj.role,
        text: obj.text,
        ...(Array.isArray(obj.sources) ? { sources: obj.sources.filter((s) => s && typeof s.title === "string" && typeof s.uri === "string") } : {}),
      });
    }
    return restored;
  } catch {
    return [];
  }
}

function writeStoredChat(uid: string, messages: ChatMessage[]): void {
  try {
    const persistable = messages
      .filter((m) => !m.ephemeral)
      .slice(-MAX_STORED_MESSAGES)
      .map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        ...(m.sources && m.sources.length > 0 ? { sources: m.sources } : {}),
      }));
    if (persistable.length === 0) {
      window.localStorage.removeItem(`${CHAT_STORAGE_PREFIX}${uid}`);
    } else {
      window.localStorage.setItem(`${CHAT_STORAGE_PREFIX}${uid}`, JSON.stringify(persistable));
    }
  } catch {
    // Ignore storage quota or private-mode errors safely.
  }
}

function clearStoredChat(uid: string): void {
  try {
    window.localStorage.removeItem(`${CHAT_STORAGE_PREFIX}${uid}`);
  } catch {
    // Ignore storage errors safely.
  }
}

function safeLinkUrl(raw: string): string | null {
  if (typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") && /^\/[A-Za-z0-9_./?=&%#-]*$/.test(raw)) {
    return raw;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function renderInlineMarkdown(text: string, keyPrefix: string, onNavigate?: () => void): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+|\/[A-Za-z0-9_./?=&%#-]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={`${keyPrefix}-c-${idx++}`} className="ai-inline-code">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("[")) {
      const labelEnd = token.indexOf("](");
      const label = token.slice(1, labelEnd);
      const url = safeLinkUrl(token.slice(labelEnd + 2, -1));
      if (url && url.startsWith("/")) {
        nodes.push(
          <Link
            key={`${keyPrefix}-l-${idx++}`}
            href={url}
            className="ai-md-link"
            onClick={onNavigate}
          >
            {label}
          </Link>,
        );
      } else if (url) {
        nodes.push(
          <a
            key={`${keyPrefix}-a-${idx++}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="ai-md-link"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function RichMessageText({ text, onNavigate }: { text: string; onNavigate?: () => void }) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listItems: { ordered: boolean; content: string }[] = [];
  let listKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const Tag = isOrdered ? "ol" : "ul";
    blocks.push(
      <Tag key={`list-${listKey++}`} className="ai-md-list">
        {listItems.map((item, i) => (
          <li key={`li-${listKey}-${i}`}>{renderInlineMarkdown(item.content, `li-${listKey}-${i}`, onNavigate)}</li>
        ))}
      </Tag>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      return;
    }

    if (/^(?:[-*_]\s*){3,}$/.test(trimmed)) {
      flushList();
      return;
    }

    if (/^\|?[\s:-]+\|[\s|:-]*$/.test(trimmed)) {
      flushList();
      return;
    }

    let line = trimmed.replace(/^>\s*/, "");
    if (!line) {
      flushList();
      return;
    }

    if (line.startsWith("|") && line.endsWith("|") && line.length > 2) {
      const cells = line
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean);
      if (cells.length === 0) return;
      line = `- ${cells.join(" — ")}`;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    const orderedMatch = line.match(/^\d+\.\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) flushList();
      listItems.push({ ordered: false, content: bulletMatch[1] });
      return;
    }
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList();
      listItems.push({ ordered: true, content: orderedMatch[1] });
      return;
    }

    flushList();

    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <div key={`h-${index}`} className="ai-md-heading">
          {renderInlineMarkdown(headingMatch[1], `h-${index}`, onNavigate)}
        </div>,
      );
      return;
    }

    blocks.push(
      <p key={`p-${index}`} className="ai-md-p">
        {renderInlineMarkdown(line, `p-${index}`, onNavigate)}
      </p>,
    );
  });

  flushList();
  return <div className="ai-md">{blocks}</div>;
}

export function StpAiChat() {
  const { user, locale, preferences, userRank } = useApp();
  const uid = user?.uid ?? null;
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [typingDots, setTypingDots] = useState(false);
  const [error, setError] = useState("");
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [quotaExhausted, setQuotaExhausted] = useState(false);
  const [hydratedUid, setHydratedUid] = useState<string | null>(null);
  // Tracks how many bubbles of a given model message ID are currently visible (for staggered || reveals).
  const [revealedCountByMsg, setRevealedCountByMsg] = useState<Record<string, number>>({});

  const threadRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);
  const prevUidRef = useRef<string | null>(null);
  const idCounter = useRef(0);
  const messagesRef = useRef<ChatMessage[]>([]);
  const inFlightRef = useRef(false);
  const pendingTextsRef = useRef<string[]>([]);
  const pendingMsgIdsRef = useRef<string[]>([]);
  const debounceTimerRef = useRef<number | null>(null);
  const revealTimersRef = useRef<number[]>([]);
  const sendBatchRef = useRef<((combinedText: string, userMsgIds: string[], isRetry?: boolean) => Promise<void>) | null>(null);

  const isEn = locale === "en";
  const prefersReducedMotion =
    preferences.reducedMotion ||
    (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const clearPendingTimers = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    for (const timer of revealTimersRef.current) {
      window.clearTimeout(timer);
    }
    revealTimersRef.current = [];
  }, []);

  useEffect(() => () => clearPendingTimers(), [clearPendingTimers]);

  // Load/clear per-account localStorage conversation; wipe on logout.
  useEffect(() => {
    const prevUid = prevUidRef.current;
    if (prevUid && prevUid !== uid) {
      clearPendingTimers();
      pendingTextsRef.current = [];
      pendingMsgIdsRef.current = [];
      if (!uid) {
        clearStoredChat(prevUid);
      }
    }
    prevUidRef.current = uid;

    if (!uid) {
      const resetTimer = window.setTimeout(() => {
        setMessages([]);
        setHydratedUid(null);
        setUsage(null);
        setQuotaExhausted(false);
        setError("");
        setLastFailedPrompt(null);
        setTypingDots(false);
        setSending(false);
        setRevealedCountByMsg({});
      }, 0);
      return () => window.clearTimeout(resetTimer);
    }

    const stored = readStoredChat(uid);
    const revealed: Record<string, number> = {};
    for (const m of stored) {
      if (m.role === "model") {
        revealed[m.id] = splitModelBubbles(m.text).length;
      }
    }
    const hydrateTimer = window.setTimeout(() => {
      setMessages(stored);
      setRevealedCountByMsg(revealed);
      setHydratedUid(uid);
    }, 0);
    return () => window.clearTimeout(hydrateTimer);
  }, [uid, clearPendingTimers]);

  // Persist non-ephemeral messages per account.
  useEffect(() => {
    if (!uid || hydratedUid !== uid) return;
    writeStoredChat(uid, messages);
  }, [uid, hydratedUid, messages]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      inputRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const frame = window.requestAnimationFrame(() => fabRef.current?.focus());
      return () => window.cancelAnimationFrame(frame);
    }
  }, [open]);

  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: prefersReducedMotion ? "auto" : "smooth" });
  }, [messages, sending, typingDots, revealedCountByMsg, open, prefersReducedMotion]);

  const scheduleFlush = useCallback((delayMs: number) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      if (inFlightRef.current) return;
      if (pendingTextsRef.current.length === 0) return;
      const combined = pendingTextsRef.current.join("\n").trim();
      const ids = [...pendingMsgIdsRef.current];
      pendingTextsRef.current = [];
      pendingMsgIdsRef.current = [];
      if (combined && sendBatchRef.current) {
        void sendBatchRef.current(combined, ids, false);
      }
    }, delayMs);
  }, []);

  const revealModelMessageStaggered = useCallback(
    (msgId: string, fullText: string, instant: boolean) => {
      const bubbles = splitModelBubbles(fullText);
      if (instant || prefersReducedMotion || bubbles.length <= 1) {
        setRevealedCountByMsg((prev) => ({ ...prev, [msgId]: bubbles.length }));
        setTypingDots(false);
        return;
      }

      setRevealedCountByMsg((prev) => ({ ...prev, [msgId]: 1 }));
      setTypingDots(true);
      let cumulative = 0;
      for (let i = 1; i < bubbles.length; i += 1) {
        cumulative += computeBubbleDelayMs(bubbles[i]);
        const targetCount = i + 1;
        const isLast = i === bubbles.length - 1;
        const timer = window.setTimeout(() => {
          setRevealedCountByMsg((prev) => ({ ...prev, [msgId]: targetCount }));
          if (isLast) setTypingDots(false);
        }, cumulative);
        revealTimersRef.current.push(timer);
      }
    },
    [prefersReducedMotion],
  );

  const sendBatch = useCallback(
    async (combinedText: string, userMsgIds: string[], isRetry = false) => {
      const text = combinedText.trim();
      if (!text || inFlightRef.current) return;

      const wordCount = text.split(/\s+/u).filter(Boolean).length;
      if (wordCount > 750) {
        setError(isEn ? "Each message is limited to 750 words." : "Mỗi câu hỏi được tối đa 750 từ.");
        return;
      }

      setError("");
      setLastFailedPrompt(null);

      // Build history excluding the current batch of user message IDs and any ephemeral crisis turns.
      const idSet = new Set(userMsgIds);
      const baseHistory = messagesRef.current.filter((m) => {
        if (m.ephemeral) return false;
        if (idSet.has(m.id)) return false;
        if (isRetry && m.role === "user" && m.text === text) return false;
        return true;
      });
      const historySnapshot = baseHistory.slice(-16).map((m) => ({
        role: m.role,
        text: m.text.slice(0, 1200),
      }));

      inFlightRef.current = true;
      setSending(true);
      setTypingDots(true);
      try {
        const currentUser = auth?.currentUser;
        if (!currentUser) {
          throw new Error(isEn ? "Please sign in to use STP AI." : "Vui lòng đăng nhập để sử dụng Trợ lý AI.");
        }
        const idToken = await currentUser.getIdToken();
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({
            message: text,
            history: historySnapshot,
            locale,
          }),
        });
        const data = (await response.json()) as {
          reply?: string;
          sources?: GroundingSource[];
          crisis?: boolean;
          message?: string;
          usage?: UsageInfo;
          retryAfterSeconds?: number;
        };

        if (data.usage) {
          setUsage(data.usage);
        }

        if (!response.ok || !data.reply) {
          if (response.status === 429 && !data.retryAfterSeconds && data.usage?.remaining === 0) {
            setQuotaExhausted(true);
          }
          throw new Error(
            data.message ||
              (isEn
                ? "Unable to reach the AI assistant right now."
                : "Không thể kết nối tới trợ lý AI lúc này."),
          );
        }

        setQuotaExhausted(false);
        const isCrisis = data.crisis === true;
        const modelMsgId = `m-${++idCounter.current}`;
        const modelMsg: ChatMessage = {
          id: modelMsgId,
          role: "model",
          text: data.reply,
          sources: Array.isArray(data.sources) ? data.sources : [],
          ...(isCrisis ? { ephemeral: true } : {}),
        };

        setMessages((prev) => {
          const updated = isCrisis
            ? prev.map((m) => (idSet.has(m.id) ? { ...m, ephemeral: true } : m))
            : prev;
          return [...updated, modelMsg];
        });
        revealModelMessageStaggered(modelMsgId, data.reply, isCrisis);
      } catch (caught) {
        setTypingDots(false);
        setError(
          caught instanceof Error
            ? caught.message
            : isEn
              ? "An unexpected error occurred."
              : "Đã xảy ra lỗi khi trò chuyện.",
        );
        setLastFailedPrompt(text);
      } finally {
        inFlightRef.current = false;
        setSending(false);
        // If user sent more messages while waiting, batch them 1.5s after the last queued message.
        if (pendingTextsRef.current.length > 0) {
          scheduleFlush(BATCH_DEBOUNCE_MS);
        }
      }
    },
    [isEn, locale, revealModelMessageStaggered, scheduleFlush],
  );

  useEffect(() => {
    sendBatchRef.current = sendBatch;
  }, [sendBatch]);

  function enqueueUserMessage(rawPrompt?: string, isImmediate = false) {
    const text = (rawPrompt ?? input).trim();
    if (!text) return;

    const wordCount = text.split(/\s+/u).filter(Boolean).length;
    if (wordCount > 750) {
      setError(isEn ? "Each message is limited to 750 words." : "Mỗi câu hỏi được tối đa 750 từ.");
      return;
    }

    setError("");
    setLastFailedPrompt(null);
    if (!rawPrompt) setInput("");

    const msgId = `u-${++idCounter.current}`;
    const userMsg: ChatMessage = {
      id: msgId,
      role: "user",
      text,
    };
    setMessages((prev) => [...prev, userMsg]);
    pendingTextsRef.current.push(text);
    pendingMsgIdsRef.current.push(msgId);
    setTypingDots(true);

    if (inFlightRef.current) {
      // Wait for current request; debounce will start cleanly once it resolves.
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      return;
    }

    scheduleFlush(isImmediate ? 0 : BATCH_DEBOUNCE_MS);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      enqueueUserMessage();
    }
  }

  function resetChat() {
    clearPendingTimers();
    pendingTextsRef.current = [];
    pendingMsgIdsRef.current = [];
    setMessages([]);
    setRevealedCountByMsg({});
    setTypingDots(false);
    setError("");
    setLastFailedPrompt(null);
    if (uid) clearStoredChat(uid);
    inputRef.current?.focus();
  }

  const prompts = isEn ? SUGGESTIONS.en : SUGGESTIONS.vi;
  const wordCount = input.trim() ? input.trim().split(/\s+/u).filter(Boolean).length : 0;

  return (
    <div className="ai-widget-root">
      <AnimatePresence>
        {open && (
          <motion.section
            className="ai-drawer"
            role="dialog"
            aria-label={isEn ? "STP AI Assistant" : "Trợ lý STP AI"}
            initial={preferences.reducedMotion ? false : { opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={preferences.reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.96 }}
            transition={{ duration: preferences.reducedMotion ? 0 : 0.2, ease: "easeOut" }}
          >
            <header className="ai-drawer-head">
              <div className="ai-head-brand">
                <div className="ai-head-avatar" aria-hidden="true">
                  <Sparkles size={17} />
                </div>
                <div className="ai-head-copy">
                  <strong>{isEn ? "STP AI Buddy" : "STP AI"}</strong>
                  <span>
                    <Globe size={11} aria-hidden="true" />
                    {isEn ? "Your TDTU student buddy" : "Bạn đồng hành sinh viên TDTU"}
                  </span>
                </div>
              </div>
              <div className="ai-head-actions">
                {messages.length > 0 && (
                  <button
                    type="button"
                    className="ai-head-btn"
                    onClick={resetChat}
                    title={isEn ? "Clear conversation" : "Xóa hội thoại"}
                    aria-label={isEn ? "Clear conversation" : "Xóa hội thoại"}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="ai-head-btn"
                  onClick={() => setOpen(false)}
                  title={isEn ? "Close" : "Đóng"}
                  aria-label={isEn ? "Close AI chat" : "Đóng khung chat AI"}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </header>

            <div className="ai-quota-bar">
              {userRank === "premium" ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Crown size={12} aria-hidden="true" />
                  {isEn ? "Premium · Unlimited STP AI messages" : "Premium · Nhắn STP AI không giới hạn"}
                </span>
              ) : (
                <>
                  <span>
                    {usage && usage.limit !== null
                      ? (isEn
                        ? `Free · ${usage.remaining ?? 0}/${usage.limit} messages left today`
                        : `Free · Còn ${usage.remaining ?? 0}/${usage.limit} lượt hôm nay`)
                      : (isEn
                        ? `Free · Up to ${AI_DAILY_LIMIT_FREE} messages/day`
                        : `Free · Tối đa ${AI_DAILY_LIMIT_FREE} lượt/ngày`)}
                  </span>
                  <Link href="/upgrade" className="ai-quota-link" onClick={() => setOpen(false)}>
                    {isEn ? "Upgrade" : "Nâng cấp"}
                  </Link>
                </>
              )}
            </div>

            <div className="ai-thread" ref={threadRef}>
              {messages.length === 0 ? (
                <div className="ai-welcome">
                  <div className="ai-welcome-badge" aria-hidden="true">
                    <BotMessageSquare size={22} />
                  </div>
                  <h3>{isEn ? "hey, what do you need" : "ê, cần hỏi gì nè"}</h3>
                  <p>
                    {isEn
                      ? "DRL, 315 TDTU rules, and anything on STP."
                      : "điểm rèn luyện, 315 văn bản TDTU, chuyện trên STP."}
                  </p>
                  <div className="ai-suggestions">
                    {prompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        className="ai-suggestion-btn"
                        onClick={() => enqueueUserMessage(prompt, true)}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === "user") {
                    return (
                      <div key={msg.id} className="ai-msg ai-msg-user">
                        <div className="ai-bubble">
                          <p className="ai-user-text">{msg.text}</p>
                        </div>
                      </div>
                    );
                  }

                  const bubbles = splitModelBubbles(msg.text);
                  const visibleCount = revealedCountByMsg[msg.id] ?? bubbles.length;
                  const visibleBubbles = bubbles.slice(0, Math.max(1, visibleCount));
                  const showSources =
                    visibleCount >= bubbles.length && msg.sources && msg.sources.length > 0;

                  return (
                    <div key={msg.id} className="ai-msg ai-msg-model">
                      {visibleBubbles.map((part, idx) => (
                        <div key={`${msg.id}-b-${idx}`} className="ai-bubble">
                          <RichMessageText text={part} onNavigate={() => setOpen(false)} />
                        </div>
                      ))}
                      {showSources && (
                        <div className="ai-sources">
                          <span className="ai-sources-label">
                            <Globe size={11} aria-hidden="true" />
                            {isEn ? "Sources" : "Nguồn tham khảo"}
                          </span>
                          <div className="ai-sources-list">
                            {msg.sources!.map((src) => {
                              const safeHref = safeLinkUrl(src.uri);
                              if (!safeHref) return null;
                              if (safeHref.startsWith("/")) {
                                return (
                                  <Link
                                    key={safeHref}
                                    href={safeHref}
                                    className="ai-source-chip"
                                    title={src.title}
                                    onClick={() => setOpen(false)}
                                  >
                                    <span>{src.title}</span>
                                  </Link>
                                );
                              }
                              return (
                                <a
                                  key={safeHref}
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="ai-source-chip"
                                  title={src.title}
                                >
                                  <span>{src.title}</span>
                                  <ExternalLink size={10} aria-hidden="true" />
                                </a>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {(sending || typingDots) && (
                <div className="ai-msg ai-msg-model">
                  <div
                    className="ai-bubble ai-typing-bubble"
                    role="status"
                    aria-label={isEn ? "Typing" : "Đang gõ"}
                  >
                    <span className="ai-typing-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                  </div>
                </div>
              )}

              {error && (
                <div className="ai-error-box" role="alert">
                  <span>{error}</span>
                  {(quotaExhausted && userRank !== "premium") ? (
                    <Link
                      href="/upgrade"
                      className="btn btn-primary ai-retry-btn"
                      onClick={() => setOpen(false)}
                    >
                      <Crown size={13} aria-hidden="true" />
                      {isEn ? "Upgrade" : "Nâng cấp"}
                    </Link>
                  ) : lastFailedPrompt ? (
                    <button
                      type="button"
                      className="btn btn-outline ai-retry-btn"
                      onClick={() => void sendBatch(lastFailedPrompt, [], true)}
                      disabled={sending}
                    >
                      {isEn ? "Retry" : "Thử lại"}
                    </button>
                  ) : null}
                </div>
              )}
            </div>

            <form
              className="ai-composer"
              onSubmit={(event) => {
                event.preventDefault();
                enqueueUserMessage();
              }}
            >
              <div className="ai-composer-box">
                <textarea
                  ref={inputRef}
                  rows={1}
                  maxLength={4000}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={isEn ? "Ask STP AI..." : "Nhắn STP AI..."}
                  aria-label={isEn ? "Message input" : "Ô nhập tin nhắn"}
                />
                <button
                  type="submit"
                  className="ai-send-btn"
                  disabled={input.trim().length === 0}
                  aria-label={isEn ? "Send message" : "Gửi tin nhắn"}
                >
                  <SendHorizontal size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="ai-composer-foot">
                {isEn
                  ? `Enter to send · ${wordCount}/750 words`
                  : `Nhấn Enter để gửi · ${wordCount}/750 từ`}
              </div>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      <motion.button
        ref={fabRef}
        type="button"
        className={`ai-fab ${open ? "is-open" : ""}`}
        onClick={() => setOpen((prev) => !prev)}
        whileHover={preferences.reducedMotion ? undefined : { y: -2, scale: 1.02 }}
        whileTap={preferences.reducedMotion ? undefined : { scale: 0.96 }}
        aria-expanded={open}
        aria-label={open ? (isEn ? "Close AI assistant" : "Đóng trợ lý AI") : (isEn ? "Open STP AI chat" : "Mở trò chuyện STP AI")}
      >
        <span className="ai-fab-icon" aria-hidden="true">
          {open ? <X size={19} /> : <Sparkles size={19} />}
          {!open && <span className="ai-fab-dot" />}
        </span>
        <span className="ai-fab-label">{open ? (isEn ? "Close" : "Đóng") : "STP AI"}</span>
      </motion.button>
    </div>
  );
}
