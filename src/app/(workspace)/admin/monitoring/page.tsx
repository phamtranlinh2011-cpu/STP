"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, getCountFromServer } from "firebase/firestore";
import {
  Activity,
  Bell,
  BookOpen,
  Briefcase,
  ClipboardList,
  Database,
  Flag,
  KeyRound,
  Lock,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { auth, db } from "@/lib/firebase/client";
import { formatDateTime } from "@/lib/utils";
import { getServerHealth, type ServerHealth } from "@/lib/server-capabilities";
import { PageHeading } from "@/components/ui/page-heading";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";

type GroqConfigView = {
  configured: boolean;
  source: "env" | "admin" | "memory" | "none";
  persistent: boolean;
  maskedKey: string;
  model: string;
  defaultModel: string;
  envConfigured: boolean;
  adminConfigured: boolean;
  memoryConfigured: boolean;
  updatedAt: string | null;
  updatedByEmail: string | null;
  canManage: boolean;
  storageMode: "firestore" | "memory";
};

type ServerConfiguration = {
  firebaseClient: boolean;
  firebaseAdmin: boolean;
  serverAuthReady: boolean;
  groq: boolean;
  turnstile: boolean;
  turnstileRequired: boolean;
};

type Metrics = {
  generatedAt: string;
  collections: Record<string, number | null>;
  configuration: ServerConfiguration;
  health: ServerHealth["readiness"] & { overallStatus: ServerHealth["status"] };
};

type CollectionMeta = {
  vi: string;
  en: string;
  icon: LucideIcon;
};

const COLLECTION_META: Record<string, CollectionMeta> = {
  users: { vi: "Thành viên", en: "Members", icon: Users },
  forumPosts: { vi: "Bài Forum", en: "Forum posts", icon: MessageSquare },
  news: { vi: "Tin tức", en: "News", icon: Newspaper },
  opportunities: { vi: "Cơ hội", en: "Opportunities", icon: Briefcase },
  tools: { vi: "Công cụ", en: "Tools", icon: Wrench },
  materials: { vi: "Tài liệu", en: "Materials", icon: BookOpen },
  reports: { vi: "Báo cáo vi phạm", en: "Reports", icon: Flag },
  notifications: { vi: "Thông báo", en: "Notifications", icon: Bell },
  auditLogs: { vi: "Nhật ký hoạt động", en: "Audit logs", icon: ClipboardList },
};

const COLLECTION_ORDER = [
  "users",
  "forumPosts",
  "news",
  "opportunities",
  "tools",
  "materials",
  "reports",
  "notifications",
  "auditLogs",
] as const;

export default function AdminMonitoringPage() {
  const { authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => {
    isEnRef.current = isEn;
  }, [isEn]);

  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const isSuperAdmin = userRole === "super_admin";
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [groqConfig, setGroqConfig] = useState<GroqConfigView | null>(null);
  const [groqApiKeyInput, setGroqApiKeyInput] = useState("");
  const [groqModelInput, setGroqModelInput] = useState("");
  const [groqSaving, setGroqSaving] = useState(false);
  const [groqDeleting, setGroqDeleting] = useState(false);
  const [groqClearOpen, setGroqClearOpen] = useState(false);
  const [groqError, setGroqError] = useState("");
  const [groqMessage, setGroqMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (forceFresh = false) => {
    await Promise.resolve();
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    if (!auth?.currentUser) {
      setLoading(false);
      setError(isEnRef.current ? "Sign in again to continue." : "Vui lòng đăng nhập lại.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const health = await getServerHealth({ fresh: forceFresh });
      const caps = health.configuration;
      const baseConfig: ServerConfiguration = {
        firebaseClient: Boolean(db),
        firebaseAdmin: caps.firebaseAdmin,
        serverAuthReady: caps.serverAuthReady,
        groq: caps.groq,
        turnstile: caps.turnstile,
        turnstileRequired: caps.turnstileRequired,
      };
      const baseHealth = {
        ...health.readiness,
        overallStatus: health.status,
      };

      let response: Response | null = null;
      const token = await auth.currentUser.getIdToken();
      const aiConfigPromise = fetch("/api/admin/ai-config", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }).catch(() => null);

      if (caps.firebaseAdmin) {
        const [metricsRes, aiConfigRes] = await Promise.all([
          fetch("/api/admin/metrics", {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }),
          aiConfigPromise,
        ]);
        response = metricsRes;
        if (aiConfigRes?.ok) {
          const cfgPayload = (await aiConfigRes.json()) as GroqConfigView;
          setGroqConfig(cfgPayload);
          setGroqModelInput(cfgPayload.model === cfgPayload.defaultModel ? "" : cfgPayload.model);
        } else {
          setGroqConfig(null);
        }
      } else {
        const aiConfigRes = await aiConfigPromise;
        if (aiConfigRes?.ok) {
          const cfgPayload = (await aiConfigRes.json()) as GroqConfigView;
          setGroqConfig(cfgPayload);
          setGroqModelInput(cfgPayload.model === cfgPayload.defaultModel ? "" : cfgPayload.model);
        } else {
          setGroqConfig(null);
        }
      }

      if ((!response || response.status === 503) && db) {
        const database = db;
        const counts = await Promise.all(
          COLLECTION_ORDER.map(async (name) => {
            if (name === "users" && userRole !== "super_admin") {
              return [name, null] as const;
            }
            try {
              const snap = await getCountFromServer(collection(database, name));
              return [name, snap.data().count] as const;
            } catch {
              return [name, null] as const;
            }
          }),
        );
        setMetrics({
          generatedAt: new Date().toISOString(),
          collections: Object.fromEntries(counts),
          configuration: baseConfig,
          health: baseHealth,
        });
        return;
      }

      if (!response) {
        throw new Error(isEnRef.current ? "Unable to load metrics." : "Không thể tải chỉ số.");
      }

      const data = (await response.json()) as {
        generatedAt?: string;
        collections?: Record<string, number | null>;
        configuration?: { firebaseAdmin?: boolean; groq?: boolean };
        message?: string;
      };
      if (!response.ok) {
        throw new Error(data.message || "Request failed");
      }

      setMetrics({
        generatedAt: typeof data.generatedAt === "string" ? data.generatedAt : new Date().toISOString(),
        collections: data.collections ?? {},
        configuration: {
          ...baseConfig,
          firebaseAdmin: Boolean(data.configuration?.firebaseAdmin ?? baseConfig.firebaseAdmin),
          groq: Boolean(data.configuration?.groq ?? baseConfig.groq),
        },
        health: baseHealth,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEnRef.current
            ? "Unable to load metrics."
            : "Không thể tải chỉ số.",
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin, userRole]);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (isAdmin) {
      Promise.resolve().then(() => {
        void load();
      });
    } else {
      Promise.resolve().then(() => setLoading(false));
    }
  }, [authLoading, accountReady, isAdmin, load]);

  const summary = useMemo(() => {
    if (!metrics) {
      return { configuredCount: 0, totalChecks: 5, totalDocs: 0, visibleCollections: 0 };
    }
    const cfg = metrics.configuration;
    const checks = [cfg.firebaseClient, cfg.firebaseAdmin, cfg.groq, cfg.serverAuthReady, cfg.turnstile];
    const configuredCount = checks.filter(Boolean).length;
    const values = Object.values(metrics.collections).filter((v): v is number => typeof v === "number");
    const totalDocs = values.reduce((acc, item) => acc + item, 0);
    return {
      configuredCount,
      totalChecks: checks.length,
      totalDocs,
      visibleCollections: values.length,
    };
  }, [metrics]);

  async function saveGroqConfig(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth?.currentUser || !isSuperAdmin || groqSaving) return;
    setGroqError("");
    setGroqMessage("");

    const trimmedKey = groqApiKeyInput.trim();
    const trimmedModel = groqModelInput.trim();
    if (!trimmedKey && !groqConfig?.adminConfigured && !groqConfig?.memoryConfigured) {
      setGroqError(isEn ? "Enter a Groq API key starting with gsk_." : "Vui lòng nhập Groq API key bắt đầu bằng gsk_.");
      return;
    }

    setGroqSaving(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const response = await fetch("/api/admin/ai-config", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          apiKey: trimmedKey,
          model: trimmedModel,
        }),
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as Partial<GroqConfigView> & { message?: string };
      if (!response.ok) {
        throw new Error(payload.message || (isEn ? "Unable to save Groq API key." : "Không thể lưu Groq API key."));
      }
      setGroqApiKeyInput("");
      const nextCfg = payload as GroqConfigView;
      setGroqConfig(nextCfg);
      setGroqModelInput(nextCfg.model === nextCfg.defaultModel ? "" : nextCfg.model);
      setMetrics((prev) =>
        prev
          ? {
              ...prev,
              configuration: { ...prev.configuration, groq: nextCfg.configured },
            }
          : prev,
      );
      setGroqMessage(
        nextCfg.persistent
          ? isEn
            ? "Saved Groq configuration securely on the server."
            : "Đã lưu cấu hình Groq AI an toàn trên máy chủ (đã mã hóa)."
          : isEn
            ? "Saved Groq API key in temporary server memory. You can test STP AI now (resets when server restarts)."
            : "Đã lưu Groq API key vào bộ nhớ tạm của máy chủ. Bạn có thể dùng thử STP AI ngay (sẽ đặt lại khi khởi động lại máy chủ).",
      );
      void getServerHealth({ fresh: true });
    } catch (cause) {
      setGroqError(
        cause instanceof Error && cause.message
          ? cause.message
          : isEn
            ? "Unable to save Groq API key."
            : "Không thể lưu Groq API key.",
      );
    } finally {
      setGroqSaving(false);
    }
  }

  async function clearGroqConfig() {
    if (!auth?.currentUser || !isSuperAdmin || groqDeleting) return;
    setGroqError("");
    setGroqMessage("");
    setGroqDeleting(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const response = await fetch("/api/admin/ai-config", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as Partial<GroqConfigView> & { message?: string };
      if (!response.ok) {
        throw new Error(payload.message || (isEn ? "Unable to clear Groq API key." : "Không thể xóa Groq API key."));
      }
      const nextCfg = payload as GroqConfigView;
      setGroqConfig(nextCfg);
      setGroqApiKeyInput("");
      setGroqClearOpen(false);
      setMetrics((prev) =>
        prev
          ? {
              ...prev,
              configuration: { ...prev.configuration, groq: nextCfg.configured },
            }
          : prev,
      );
      setGroqMessage(
        isEn
          ? "Removed the admin-managed Groq API key."
          : "Đã xóa khóa Groq API lưu trong trang Quản trị.",
      );
      void getServerHealth({ fresh: true });
    } catch (cause) {
      setGroqError(
        cause instanceof Error && cause.message
          ? cause.message
          : isEn
            ? "Unable to clear Groq API key."
            : "Không thể xóa Groq API key.",
      );
    } finally {
      setGroqDeleting(false);
    }
  }

  if (authLoading || !accountReady) {
    return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"} />;
  }

  if (!isAdmin) {
    return (
      <section className="card card-pad">
        <EmptyState
          icon={ShieldAlert}
          title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"}
          description={
            isEn
              ? "This area is restricted to verified STP administrators."
              : "Khu vực này chỉ dành cho quản trị viên STP đã xác minh."
          }
        />
      </section>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="OPERATIONS"
        title={isEn ? "System monitoring" : "Giám sát hệ thống"}
        description={
          isEn
            ? "Live server capability diagnostics, environment setup guidance, and Firestore collection counts."
            : "Theo dõi trạng thái tích hợp phía máy chủ, hướng dẫn cấu hình biến môi trường an toàn và thống kê dữ liệu."
        }
        action={
          <button type="button" className="btn btn-outline" onClick={() => void load(true)}>
            <RefreshCw size={14} aria-hidden="true" />
            {isEn ? "Refresh" : "Tải lại"}
          </button>
        }
      />

      {error && !loading && Boolean(metrics) && (
        <div className="alert" role="status">
          {error}
        </div>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} label={isEn ? "Loading metrics" : "Đang tải chỉ số"} />
      ) : error && !metrics ? (
        <ErrorState
          title={isEn ? "Metrics could not be loaded" : "Không thể tải chỉ số"}
          description={error}
          retry={() => void load(true)}
          retryLabel={isEn ? "Try again" : "Thử lại"}
        />
      ) : !metrics ? (
        <section className="card">
          <EmptyState
            icon={Activity}
            title={isEn ? "No metrics available" : "Chưa có dữ liệu giám sát"}
            description={isEn ? "The server did not return metrics." : "Máy chủ chưa trả về chỉ số."}
          />
        </section>
      ) : (
        <>
          <div className="grid stats-grid" style={{ marginTop: 0 }}>
            <div className="card stat-card">
              <div className="stat-top">
                <span>{isEn ? "Readiness & capabilities" : "Trạng thái sẵn sàng"}</span>
                <span className="stat-icon">
                  <Server size={16} aria-hidden="true" />
                </span>
              </div>
              <div className="stat-value">
                {summary.configuredCount}/{summary.totalChecks}
              </div>
              <div className="stat-foot">
                {!metrics.health.ready
                  ? isEn
                    ? "Degraded: database check failed"
                    : "Suy giảm: mất kết nối cơ sở dữ liệu"
                  : metrics.health.overallStatus === "ok"
                    ? isEn
                      ? "All server & database checks OK"
                      : "Máy chủ & cơ sở dữ liệu sẵn sàng"
                    : isEn
                      ? "Degraded: client fallback mode"
                      : "Chế độ dự phòng (Client + Rules)"}
              </div>
            </div>

            <div className="card stat-card">
              <div className="stat-top">
                <span>Groq AI</span>
                <span className="stat-icon">
                  <Sparkles size={16} aria-hidden="true" />
                </span>
              </div>
              <div className="stat-value" style={{ fontSize: 22 }}>
                {metrics.configuration.groq
                  ? isEn
                    ? "Ready"
                    : "Sẵn sàng"
                  : isEn
                    ? "Not set"
                    : "Chưa cấu hình"}
              </div>
              <div className="stat-foot">
                {metrics.configuration.groq
                  ? isEn
                    ? "STP AI assistant powered by Groq"
                    : "Trợ lý STP AI đang hoạt động (Groq)"
                  : isEn
                    ? "Requires GROQ_API_KEY"
                    : "Cần gán GROQ_API_KEY"}
              </div>
            </div>

            <div className="card stat-card">
              <div className="stat-top">
                <span>{isEn ? "Tracked records" : "Tổng bản ghi"}</span>
                <span className="stat-icon">
                  <Database size={16} aria-hidden="true" />
                </span>
              </div>
              <div className="stat-value">
                {summary.totalDocs.toLocaleString(isEn ? "en-US" : "vi-VN")}
              </div>
              <div className="stat-foot">
                {isEn
                  ? `Across ${summary.visibleCollections} accessible collections`
                  : `Trên ${summary.visibleCollections} collection được đếm`}
              </div>
            </div>

            <div className="card stat-card">
              <div className="stat-top">
                <span>{isEn ? "Last synced" : "Cập nhật lần cuối"}</span>
                <span className="stat-icon">
                  <Activity size={16} aria-hidden="true" />
                </span>
              </div>
              <div className="stat-value" style={{ fontSize: 18, lineHeight: 1.35 }}>
                {formatDateTime(metrics.generatedAt, isEn ? "en-US" : "vi-VN")}
              </div>
              <div className="stat-foot">
                {isEn ? "Real-time /api/health & Firestore count" : "Kiểm tra trực tiếp từ /api/health"}
              </div>
            </div>
          </div>

          <div className="grid two-col-equal" style={{ marginBottom: 18 }}>
            <section className="card card-pad">
              <div className="panel-head">
                <div>
                  <h2 className="section-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <ShieldCheck size={17} aria-hidden="true" />
                    {isEn ? "Service & security status" : "Trạng thái dịch vụ & bảo mật"}
                  </h2>
                  <p className="section-subtitle">
                    {isEn
                      ? "Runtime status reported by server environment checks."
                      : "Trạng thái thực tế được kiểm tra từ cấu hình máy chủ hiện tại."}
                  </p>
                </div>
              </div>

              <div className="monitoring-status-list">
                <div className="monitoring-status-row">
                  <div className="monitoring-status-main">
                    <span className="monitoring-status-icon">
                      <Activity size={16} aria-hidden="true" />
                    </span>
                    <div className="monitoring-status-copy">
                      <strong>{isEn ? "Server Readiness (/api/health/ready)" : "Sẵn sàng hệ thống (/api/health/ready)"}</strong>
                      <span>
                        {isEn
                          ? `Liveness OK · Mode: ${metrics.health.mode}${metrics.health.firestoreLatencyMs !== null ? ` · Firestore ${metrics.health.firestoreLatencyMs}ms` : ""}`
                          : `Liveness OK · Chế độ: ${metrics.health.mode}${metrics.health.firestoreLatencyMs !== null ? ` · Firestore ${metrics.health.firestoreLatencyMs}ms` : ""}`}
                      </span>
                    </div>
                  </div>
                  <span className={`badge ${!metrics.health.ready ? "badge-red" : metrics.health.overallStatus === "ok" ? "badge-green" : "badge-amber"}`}>
                    {!metrics.health.ready
                      ? (isEn ? "Unavailable" : "Lỗi kết nối")
                      : metrics.health.overallStatus === "ok"
                        ? (isEn ? "Ready" : "Sẵn sàng")
                        : (isEn ? "Degraded" : "Suy giảm")}
                  </span>
                </div>

                <div className="monitoring-status-row">
                  <div className="monitoring-status-main">
                    <span className="monitoring-status-icon">
                      <Database size={16} aria-hidden="true" />
                    </span>
                    <div className="monitoring-status-copy">
                      <strong>Firebase Client & Firestore</strong>
                      <span>
                        {isEn
                          ? `Database probe (${metrics.health.firestoreMode}): ${metrics.health.firestoreOk ? "reachable" : "unreachable"}.`
                          : `Kiểm tra truy cập Firestore (${metrics.health.firestoreMode}): ${metrics.health.firestoreOk ? "kết nối tốt" : "không truy cập được"}.`}
                      </span>
                    </div>
                  </div>
                  <span className={`badge ${metrics.configuration.firebaseClient && metrics.health.firestoreOk ? "badge-green" : "badge-red"}`}>
                    {metrics.configuration.firebaseClient && metrics.health.firestoreOk
                      ? isEn
                        ? "Connected"
                        : "Đã kết nối"
                      : isEn
                        ? "Unavailable"
                        : "Chưa kết nối"}
                  </span>
                </div>

                <div className="monitoring-status-row">
                  <div className="monitoring-status-main">
                    <span className="monitoring-status-icon">
                      <Server size={16} aria-hidden="true" />
                    </span>
                    <div className="monitoring-status-copy">
                      <strong>Firebase Admin SDK</strong>
                      <span>
                        {isEn
                          ? "Server-side account suspension, rank updates, and metrics."
                          : "Khóa tài khoản Auth, nâng hạng và API quản trị máy chủ."}
                      </span>
                    </div>
                  </div>
                  <span className={`badge ${metrics.configuration.firebaseAdmin ? "badge-green" : "badge-amber"}`}>
                    {metrics.configuration.firebaseAdmin
                      ? isEn
                        ? "Configured"
                        : "Đã cấu hình"
                      : isEn
                        ? "Client fallback"
                        : "Chạy qua Client"}
                  </span>
                </div>

                <div className="monitoring-status-row">
                  <div className="monitoring-status-main">
                    <span className="monitoring-status-icon">
                      <Sparkles size={16} aria-hidden="true" />
                    </span>
                    <div className="monitoring-status-copy">
                      <strong>Groq AI API</strong>
                      <span>
                        {isEn
                          ? "Powers STP AI assistant chat (/api/chat)."
                          : "Vận hành trợ lý STP AI (/api/chat)."}
                      </span>
                    </div>
                  </div>
                  <span className={`badge ${metrics.configuration.groq ? "badge-green" : "badge-red"}`}>
                    {metrics.configuration.groq
                      ? isEn
                        ? "Configured"
                        : "Đã cấu hình"
                      : isEn
                        ? "Missing"
                        : "Chưa có key"}
                  </span>
                </div>

                <div className="monitoring-status-row">
                  <div className="monitoring-status-main">
                    <span className="monitoring-status-icon">
                      <KeyRound size={16} aria-hidden="true" />
                    </span>
                    <div className="monitoring-status-copy">
                      <strong>{isEn ? "Server Auth & Hash Secret" : "Xác thực máy chủ & Hash"}</strong>
                      <span>
                        {isEn
                          ? "Username lookup and server-side registration hardening."
                          : "Đăng nhập theo username và bảo vệ đăng ký phía máy chủ."}
                      </span>
                    </div>
                  </div>
                  <span className={`badge ${metrics.configuration.serverAuthReady ? "badge-green" : "badge-amber"}`}>
                    {metrics.configuration.serverAuthReady
                      ? isEn
                        ? "Ready"
                        : "Sẵn sàng"
                      : isEn
                        ? "Incomplete"
                        : "Chưa đủ"}
                  </span>
                </div>

                <div className="monitoring-status-row">
                  <div className="monitoring-status-main">
                    <span className="monitoring-status-icon">
                      <Lock size={16} aria-hidden="true" />
                    </span>
                    <div className="monitoring-status-copy">
                      <strong>Cloudflare Turnstile</strong>
                      <span>
                        {metrics.configuration.turnstileRequired
                          ? isEn
                            ? "Required on registration requests."
                            : "Đang bật kiểm tra chống bot khi đăng ký."
                          : isEn
                            ? "Optional bot protection on auth forms."
                            : "Bảo vệ chống bot cho biểu mẫu đăng ký/đăng nhập."}
                      </span>
                    </div>
                  </div>
                  <span className={`badge ${metrics.configuration.turnstile ? "badge-green" : ""}`}>
                    {metrics.configuration.turnstile
                      ? isEn
                        ? "Enabled"
                        : "Đang bật"
                      : isEn
                        ? "Disabled"
                        : "Chưa bật"}
                  </span>
                </div>
              </div>
            </section>

            <section className="card card-pad">
              <div className="panel-head">
                <div>
                  <h2 className="section-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <KeyRound size={17} aria-hidden="true" />
                    {isEn ? "Environment configuration guide" : "Cấu hình khóa & biến môi trường"}
                  </h2>
                  <p className="section-subtitle">
                    {isEn
                      ? "Server secrets are managed outside the browser to prevent credential exposure."
                      : "Khóa bí mật chỉ được thiết lập ở môi trường máy chủ để tránh lộ qua trình duyệt."}
                  </p>
                </div>
              </div>

              <div className="settings-note">
                <Lock size={16} aria-hidden="true" />
                <span>
                  {isEn
                    ? "Firebase Admin credentials must be set in hosting Secrets. Super Admins can assign an encrypted Groq API key below (an environment GROQ_API_KEY overrides it)."
                    : "Khóa Firebase Admin chỉ nên đặt trong Secrets / Environment Variables của máy chủ. Super Admin có thể gán Groq API Key (mã hóa phía máy chủ) ở khung bên dưới; nếu biến GROQ_API_KEY có sẵn trên máy chủ thì sẽ được ưu tiên."}
                </span>
              </div>

              <div className="monitoring-env-list">
                <div className="monitoring-env-row">
                  <div className="monitoring-env-head">
                    <code className="monitoring-env-code">GROQ_API_KEY</code>
                    <span className={`badge ${metrics.configuration.groq ? "badge-green" : "badge-red"}`}>
                      {metrics.configuration.groq ? (isEn ? "Set" : "Đã có") : isEn ? "Required for AI" : "Cần cho AI"}
                    </span>
                  </div>
                  <p>
                    {isEn
                      ? "Enables server-side /api/chat powered by Groq. Optional GROQ_MODEL overrides default (llama-3.3-70b-versatile)."
                      : "Kích hoạt STP AI (/api/chat) qua Groq. Có thể kèm GROQ_MODEL (mặc định llama-3.3-70b-versatile)."}
                  </p>
                </div>

                <div className="monitoring-env-row">
                  <div className="monitoring-env-head">
                    <code className="monitoring-env-code">FIREBASE_SERVICE_ACCOUNT_JSON</code>
                    <span className={`badge ${metrics.configuration.firebaseAdmin ? "badge-green" : "badge-amber"}`}>
                      {metrics.configuration.firebaseAdmin ? (isEn ? "Set" : "Đã có") : isEn ? "Optional" : "Tùy chọn"}
                    </span>
                  </div>
                  <p>
                    {isEn
                      ? "Enables server-side Firebase Admin APIs and disabling Auth users directly. On Google Cloud, prefer Application Default Credentials (IAM) over static keys."
                      : "Bật API quản trị phía máy chủ (khóa Auth trực tiếp, thống kê server). Trên Google Cloud nên dùng IAM / Application Default Credentials nếu có."}
                  </p>
                </div>

                <div className="monitoring-env-row">
                  <div className="monitoring-env-head">
                    <code className="monitoring-env-code">IDENTIFIER_HASH_SECRET</code>
                    <span className={`badge ${metrics.configuration.serverAuthReady ? "badge-green" : "badge-amber"}`}>
                      {metrics.configuration.serverAuthReady ? (isEn ? "Ready" : "Sẵn sàng") : ">= 32 chars"}
                    </span>
                  </div>
                  <p>
                    {isEn
                      ? "Random 32+ character secret used with Firebase Admin for rate-limited server auth & privacy hashing."
                      : "Chuỗi bí mật ngẫu nhiên từ 32 ký tự trở lên dùng cùng Firebase Admin để băm định danh an toàn."}
                  </p>
                </div>
              </div>

              <div className="monitoring-quick-links">
                <Link href="/admin/audit" className="btn btn-outline">
                  <ClipboardList size={14} aria-hidden="true" />
                  {isEn ? "View audit log" : "Xem nhật ký hoạt động"}
                </Link>
                {userRole === "super_admin" && (
                  <Link href="/admin/users" className="btn btn-outline">
                    <Users size={14} aria-hidden="true" />
                    {isEn ? "Manage members" : "Quản lý thành viên"}
                  </Link>
                )}
              </div>
            </section>
          </div>

          <section className="card card-pad" style={{ marginBottom: 18 }}>
            <div className="panel-head">
              <div>
                <h2 className="section-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Sparkles size={17} aria-hidden="true" />
                  {isEn ? "Groq API key management" : "Gán Groq API Key (Admin)"}
                </h2>
                <p className="section-subtitle">
                  {isEn
                    ? "Store an encrypted Groq API key server-side without exposing it back to browsers."
                    : "Lưu khóa Groq API đã mã hóa phía máy chủ; khóa đầy đủ không bao giờ hiển thị lại ra trình duyệt."}
                </p>
              </div>
              <span className={`badge ${groqConfig?.configured || metrics.configuration.groq ? "badge-green" : "badge-red"}`}>
                {groqConfig?.source === "env"
                  ? isEn ? "Source: Env var" : "Nguồn: Biến môi trường"
                  : groqConfig?.source === "admin"
                    ? isEn ? "Source: Admin key" : "Nguồn: Admin đã gán"
                    : groqConfig?.source === "memory"
                      ? isEn ? "Source: Server memory" : "Nguồn: Bộ nhớ máy chủ (tạm)"
                      : metrics.configuration.groq
                        ? isEn ? "Configured" : "Đã cấu hình"
                        : isEn ? "Not configured" : "Chưa cấu hình"}
              </span>
            </div>

            {groqError && <div className="alert" role="alert" style={{ marginBottom: 12 }}>{groqError}</div>}
            {groqMessage && <div className="alert success" role="status" style={{ marginBottom: 12 }}>{groqMessage}</div>}

            {!metrics.configuration.firebaseAdmin && (
              <div className="settings-note" style={{ marginBottom: 14 }}>
                <Lock size={16} aria-hidden="true" />
                <span>
                  {isEn
                    ? "Running without FIREBASE_SERVICE_ACCOUNT_JSON: keys entered here are kept only in temporary server memory (never in your browser or public database) and reset when the server restarts. Super Admin can test STP AI immediately; set GROQ_API_KEY in Secrets or configure Firebase Admin for permanent storage and full member access."
                    : "Máy chủ chưa có FIREBASE_SERVICE_ACCOUNT_JSON nên khóa bạn nhập sẽ được giữ tạm trong bộ nhớ máy chủ (không lưu trên trình duyệt hay bảng công khai) và mất khi máy chủ khởi động lại. Super Admin có thể dùng thử STP AI ngay sau khi lưu; để lưu vĩnh viễn và mở cho mọi thành viên, hãy đặt GROQ_API_KEY trong Secrets hoặc cấu hình Firebase Admin."}
                </span>
              </div>
            )}

            <div className="monitoring-env-list" style={{ marginBottom: 14 }}>
              <div className="monitoring-env-row">
                <div className="monitoring-env-head">
                  <code className="monitoring-env-code">
                    {groqConfig?.maskedKey || (isEn ? "No key assigned" : "Chưa có khóa")}
                  </code>
                  <span className="badge badge-blue">
                    {groqConfig?.model || "llama-3.3-70b-versatile"}
                  </span>
                </div>
                <p>
                  {groqConfig?.envConfigured
                    ? isEn
                      ? "GROQ_API_KEY is set in server environment variables and takes priority over any web-entered key."
                      : "Biến môi trường GROQ_API_KEY đang bật và được ưu tiên cao hơn khóa nhập trên web."
                    : (groqConfig?.adminConfigured || groqConfig?.memoryConfigured) && groqConfig.updatedAt
                      ? isEn
                        ? `Saved by ${groqConfig.updatedByEmail || "Super Admin"} · ${formatDateTime(groqConfig.updatedAt, "en-US")}${groqConfig.source === "memory" ? " (temporary server memory)" : ""}`
                        : `Đã lưu bởi ${groqConfig.updatedByEmail || "Super Admin"} · ${formatDateTime(groqConfig.updatedAt, "vi-VN")}${groqConfig.source === "memory" ? " (tạm trên bộ nhớ máy chủ)" : ""}`
                      : isEn
                        ? "No key assigned from the web panel yet."
                        : "Chưa có khóa nào được nhập trên web."}
                </p>
              </div>
            </div>

            {!isSuperAdmin ? (
              <div className="settings-note">
                <Lock size={16} aria-hidden="true" />
                <span>
                  {isEn
                    ? "Only Super Admin accounts can assign or delete the Groq API key."
                    : "Chỉ tài khoản Super Admin mới có quyền gán hoặc xóa Groq API key."}
                </span>
              </div>
            ) : (
              <form className="stack-form" onSubmit={(event) => void saveGroqConfig(event)} style={{ maxWidth: 640 }}>
                <div className="field">
                  <label htmlFor="admin-groq-key">
                    {isEn ? "Groq API key" : "Groq API key mới"}
                  </label>
                  <input
                    id="admin-groq-key"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    className="input"
                    value={groqApiKeyInput}
                    onChange={(event) => setGroqApiKeyInput(event.target.value)}
                    placeholder={
                      groqConfig?.adminConfigured || groqConfig?.memoryConfigured
                        ? isEn ? "Leave blank to keep current saved key" : "Để trống nếu chỉ đổi mô hình"
                        : "gsk_..."
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="admin-groq-model">
                    {isEn ? "Model (optional)" : "Mô hình Groq (tùy chọn)"}
                  </label>
                  <input
                    id="admin-groq-model"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    className="input"
                    value={groqModelInput}
                    onChange={(event) => setGroqModelInput(event.target.value)}
                    placeholder={groqConfig?.defaultModel || "llama-3.3-70b-versatile"}
                  />
                </div>
                <div className="toolbar">
                  <button type="submit" className="btn btn-primary" disabled={groqSaving || groqDeleting}>
                    <KeyRound size={14} aria-hidden="true" />
                    {groqSaving
                      ? isEn ? "Saving..." : "Đang lưu..."
                      : isEn ? "Save Groq API key" : "Lưu API Key"}
                  </button>
                  {(groqConfig?.adminConfigured || groqConfig?.memoryConfigured) && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={groqSaving || groqDeleting}
                      onClick={() => setGroqClearOpen(true)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {isEn ? "Clear saved key" : "Xóa khóa đã lưu"}
                    </button>
                  )}
                </div>
              </form>
            )}
          </section>

          <section className="card card-pad">
            <div className="panel-head">
              <div>
                <h2 className="section-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Database size={17} aria-hidden="true" />
                  {isEn ? "Collection overview" : "Tổng quan dữ liệu Firestore"}
                </h2>
                <p className="section-subtitle">
                  {userRole === "super_admin" || metrics.configuration.firebaseAdmin
                    ? isEn
                      ? "Document counts across core STP collections."
                      : "Số lượng bản ghi hiện có trên các collection chính của STP."
                    : isEn
                      ? "Note: Member count is restricted to Super Admin when running without Firebase Admin SDK."
                      : "Lưu ý: Số lượng thành viên chỉ hiển thị với Super Admin khi chưa bật Firebase Admin SDK."}
                </p>
              </div>
              <span className="badge badge-blue">
                {summary.totalDocs.toLocaleString(isEn ? "en-US" : "vi-VN")} {isEn ? "docs" : "bản ghi"}
              </span>
            </div>

            <div className="monitoring-collections-grid">
              {COLLECTION_ORDER.map((name) => {
                const count = metrics.collections[name] ?? null;
                const meta = COLLECTION_META[name];
                const Icon = meta?.icon ?? Database;
                return (
                  <div className="monitoring-collection-card" key={name}>
                    <div className="monitoring-collection-left">
                      <span className="monitoring-collection-icon">
                        <Icon size={16} aria-hidden="true" />
                      </span>
                      <div className="monitoring-collection-meta">
                        <strong>{meta ? meta[isEn ? "en" : "vi"] : name}</strong>
                        <span>{name}</span>
                      </div>
                    </div>
                    <div className="monitoring-collection-count">
                      {typeof count === "number" ? count.toLocaleString(isEn ? "en-US" : "vi-VN") : "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>
            {isEn
              ? "This page reports live capability readiness and Firestore collection counts; it is not an external APM or log-streaming console."
              : "Trang này hiển thị trạng thái cấu hình dịch vụ và số liệu bản ghi Firestore theo thời gian thực."}
          </p>
        </>
      )}

      <ConfirmModal
        open={groqClearOpen}
        tone="danger"
        title={isEn ? "Clear saved Groq API key?" : "Xóa Groq API key đã lưu?"}
        description={
          isEn
            ? "This removes the admin-managed Groq API key from server storage. If GROQ_API_KEY is not set in environment variables, STP AI will pause until a new key is assigned."
            : "Thao tác này sẽ xóa khóa Groq API do Admin gán khỏi máy chủ. Nếu biến môi trường GROQ_API_KEY chưa được thiết lập, STP AI sẽ tạm ngưng cho tới khi bạn gán khóa mới."
        }
        confirmLabel={groqDeleting ? (isEn ? "Clearing..." : "Đang xóa...") : (isEn ? "Clear key" : "Xóa khóa")}
        cancelLabel={isEn ? "Cancel" : "Hủy"}
        busy={groqDeleting}
        onConfirm={() => void clearGroqConfig()}
        onClose={() => setGroqClearOpen(false)}
      />
    </>
  );
}
