"use client";

import Link from "next/link";
import { KeyboardEvent, ReactNode, useEffect, useRef, useState } from "react";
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
};

type UsageInfo = {
  used: number;
  limit: number | null;
  remaining: number | null;
};

const SUGGESTIONS = {
  vi: [
    "Bạn là ai và có biết mình là ai không? ✨",
    "Có luật hay quy định nào về tuyển sinh TDTU không? 📚",
    "Mẹo tích điểm rèn luyện (DRL) hiệu quả học kỳ này? 🎓",
  ],
  en: [
    "Who are you, and do you know who I am? ✨",
    "Any TDTU admission rules or decrees I should check? 📚",
    "Tips to earn training points (DRL) effectively this semester? 🎓",
  ],
} as const;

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

function getShortFirstName(displayName?: string | null): string {
  const parts = (displayName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  return parts[parts.length - 1].slice(0, 24);
}

export function StpAiChat() {
  const { user, locale, preferences, userRank } = useApp();
  const shortName = getShortFirstName(user?.displayName);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [quotaExhausted, setQuotaExhausted] = useState(false);

  const threadRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);
  const idCounter = useRef(0);

  const isEn = locale === "en";
  const prefersReducedMotion =
    preferences.reducedMotion ||
    (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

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
  }, [messages, sending, open, prefersReducedMotion]);

  async function sendMessage(rawPrompt?: string, isRetry = false) {
    const text = (rawPrompt ?? input).trim();
    if (!text || sending) return;

    const wordCount = text.split(/\s+/u).filter(Boolean).length;
    if (wordCount > 750) {
      setError(isEn ? "Each message is limited to 750 words." : "Mỗi câu hỏi được tối đa 750 từ.");
      return;
    }
    setError("");
    setLastFailedPrompt(null);
    if (!rawPrompt) setInput("");

    const baseHistory =
      isRetry &&
      messages.length > 0 &&
      messages[messages.length - 1].role === "user" &&
      messages[messages.length - 1].text === text
        ? messages.slice(0, -1)
        : messages;
    const historySnapshot = baseHistory.slice(-16).map((m) => ({
      role: m.role,
      text: m.text.slice(0, 1200),
    }));

    if (!isRetry) {
      const userMsg: ChatMessage = {
        id: `u-${++idCounter.current}`,
        role: "user",
        text,
      };
      setMessages((prev) => [...prev, userMsg]);
    }

    setSending(true);
    try {
      const currentUser = auth?.currentUser;
      if (!currentUser) throw new Error(isEn ? "Please sign in to use STP AI." : "Vui lòng đăng nhập để sử dụng Trợ lý AI.");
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
        message?: string;
        usage?: UsageInfo;
      };

      if (data.usage) {
        setUsage(data.usage);
      }

      if (!response.ok || !data.reply) {
        if (response.status === 429) {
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
      const modelMsg: ChatMessage = {
        id: `m-${++idCounter.current}`,
        role: "model",
        text: data.reply,
        sources: Array.isArray(data.sources) ? data.sources : [],
      };
      setMessages((prev) => [...prev, modelMsg]);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : isEn
            ? "An unexpected error occurred."
            : "Đã xảy ra lỗi khi trò chuyện.",
      );
      setLastFailedPrompt(text);
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  function resetChat() {
    if (sending) return;
    setMessages([]);
    setError("");
    setLastFailedPrompt(null);
    inputRef.current?.focus();
  }

  const prompts = isEn ? SUGGESTIONS.en : SUGGESTIONS.vi;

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
                    disabled={sending}
                    title={isEn ? "New conversation" : "Cuộc trò chuyện mới"}
                    aria-label={isEn ? "Reset conversation" : "Làm mới hội thoại"}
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
                  <h3>
                    {isEn
                      ? (shortName ? `Hey ${shortName}! Ready to chat? ✨` : "Hey there! How can I help? ✨")
                      : (shortName ? `Chào ${shortName} nha! ✨` : "Xin chào! Mình là STP AI nè ✨")}
                  </h3>
                  <p>
                    {isEn
                      ? "I'm STP AI — your friendly companion for DRL, 315 TDTU rules/decrees, study tips, and everything public on STP."
                      : "Mình là STP AI — bạn đồng hành siêu nhiệt tình về điểm rèn luyện (DRL), 315 văn bản TDTU và mọi thông tin trên STP 🎓"}
                  </p>
                  <div className="ai-suggestions">
                    {prompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        className="ai-suggestion-btn"
                        onClick={() => void sendMessage(prompt)}
                        disabled={sending}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`ai-msg ${msg.role === "user" ? "ai-msg-user" : "ai-msg-model"}`}
                  >
                    <div className="ai-bubble">
                      {msg.role === "user" ? (
                        <p className="ai-user-text">{msg.text}</p>
                      ) : (
                        <RichMessageText text={msg.text} onNavigate={() => setOpen(false)} />
                      )}
                    </div>
                    {msg.role === "model" && msg.sources && msg.sources.length > 0 && (
                      <div className="ai-sources">
                        <span className="ai-sources-label">
                          <Globe size={11} aria-hidden="true" />
                          {isEn ? "Sources" : "Nguồn tham khảo"}
                        </span>
                        <div className="ai-sources-list">
                          {msg.sources.map((src) => {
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
                ))
              )}

              {sending && (
                <div className="ai-msg ai-msg-model">
                  <div className="ai-bubble ai-typing-bubble">
                    <span className="ai-typing-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <span className="ai-typing-label">
                      {isEn ? "STP AI is thinking..." : "STP AI đang nghĩ xíu nè..."}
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
                      onClick={() => void sendMessage(lastFailedPrompt, true)}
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
                void sendMessage();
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
                  placeholder={
                    isEn ? "Ask STP AI anything..." : "Nhập câu hỏi cho STP AI..."
                  }
                  disabled={sending}
                  aria-label={isEn ? "Message input" : "Ô nhập tin nhắn"}
                />
                <button
                  type="submit"
                  className="ai-send-btn"
                  disabled={sending || input.trim().length === 0}
                  aria-label={isEn ? "Send message" : "Gửi tin nhắn"}
                >
                  <SendHorizontal size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="ai-composer-foot">
                {isEn
                  ? `Enter to send · ${input.trim() ? input.trim().split(/\s+/u).filter(Boolean).length : 0}/750 words`
                  : `Nhấn Enter để gửi · ${input.trim() ? input.trim().split(/\s+/u).filter(Boolean).length : 0}/750 từ`}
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
