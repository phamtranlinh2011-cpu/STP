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
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { auth, db } from "@/lib/firebase/client";
import { formatDateTime } from "@/lib/utils";
import { getServerHealth, type ServerHealth } from "@/lib/server-capabilities";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";

type ServerConfiguration = {
  firebaseClient: boolean;
  firebaseAdmin: boolean;
  serverAuthReady: boolean;
  gemini: boolean;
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
  const [metrics, setMetrics] = useState<Metrics | null>(null);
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
        gemini: caps.gemini,
        turnstile: caps.turnstile,
        turnstileRequired: caps.turnstileRequired,
      };
      const baseHealth = {
        ...health.readiness,
        overallStatus: health.status,
      };

      let response: Response | null = null;
      if (caps.firebaseAdmin) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/metrics", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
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
        configuration?: { firebaseAdmin?: boolean; gemini?: boolean };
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
          gemini: Boolean(data.configuration?.gemini ?? baseConfig.gemini),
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
    const checks = [cfg.firebaseClient, cfg.firebaseAdmin, cfg.gemini, cfg.serverAuthReady, cfg.turnstile];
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
                <span>Gemini AI</span>
                <span className="stat-icon">
                  <Sparkles size={16} aria-hidden="true" />
                </span>
              </div>
              <div className="stat-value" style={{ fontSize: 22 }}>
                {metrics.configuration.gemini
                  ? isEn
                    ? "Ready"
                    : "Sẵn sàng"
                  : isEn
                    ? "Not set"
                    : "Chưa cấu hình"}
              </div>
              <div className="stat-foot">
                {metrics.configuration.gemini
                  ? isEn
                    ? "STP AI chat & DRL scanner active"
                    : "STP AI chat & quét DRL hoạt động"
                  : isEn
                    ? "Requires server GEMINI_API_KEY"
                    : "Cần thiết lập biến GEMINI_API_KEY"}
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
                      <strong>Gemini AI API</strong>
                      <span>
                        {isEn
                          ? "Powers STP AI assistant and DRL training-point scanner."
                          : "Vận hành trợ lý STP AI và tính năng quét ảnh ĐRL."}
                      </span>
                    </div>
                  </div>
                  <span className={`badge ${metrics.configuration.gemini ? "badge-green" : "badge-red"}`}>
                    {metrics.configuration.gemini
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
                    ? "For security, API keys and Firebase Admin credentials cannot be entered or saved from web forms. Set them in your hosting environment Secrets (or .env.local in self-hosted runs), restart the server, then refresh this page."
                    : "Vì lý do bảo mật, không nhập hay lưu trực tiếp Gemini API Key hoặc khóa Firebase Admin trên giao diện web. Hãy cấu hình trong mục Secrets / Environment Variables của nền tảng triển khai, khởi động lại máy chủ rồi bấm Tải lại."}
                </span>
              </div>

              <div className="monitoring-env-list">
                <div className="monitoring-env-row">
                  <div className="monitoring-env-head">
                    <code className="monitoring-env-code">GEMINI_API_KEY</code>
                    <span className={`badge ${metrics.configuration.gemini ? "badge-green" : "badge-red"}`}>
                      {metrics.configuration.gemini ? (isEn ? "Set" : "Đã có") : isEn ? "Required for AI" : "Cần cho AI"}
                    </span>
                  </div>
                  <p>
                    {isEn
                      ? "Enables server-side /api/chat and /api/drl/scan. Optional GEMINI_MODEL overrides default model."
                      : "Kích hoạt STP AI (/api/chat) và quét ảnh ĐRL (/api/drl/scan). Có thể kèm GEMINI_MODEL."}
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
    </>
  );
}
