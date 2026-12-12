"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { collection, getCountFromServer } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/client";
import { getServerCapabilities } from "@/lib/server-capabilities";
import { Activity, RefreshCw, Server, Database, ShieldAlert } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";

type Metrics = { generatedAt: string; collections: Record<string, number | null>; configuration: { firebaseAdmin: boolean; gemini: boolean } };
const LABELS: Record<string, string> = { users: "Thành viên", forumPosts: "Bài Forum", news: "Tin tức", opportunities: "Cơ hội", tools: "Công cụ", materials: "Tài liệu", reports: "Báo cáo", notifications: "Thông báo", auditLogs: "Audit events" };
export default function AdminMonitoringPage() {
  const { authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    await Promise.resolve();
    if (!isAdmin) { setLoading(false); return; }
    if (!auth?.currentUser) { setLoading(false); setError(isEnRef.current ? "Sign in again to continue." : "Vui lòng đăng nhập lại."); return; }
    setLoading(true); setError("");
    try {
      const caps = await getServerCapabilities();
      let response: Response | null = null;
      if (caps.firebaseAdmin) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/metrics", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      }
      if ((!response || response.status === 503) && db) {
        const database = db;
        const names = ["users", "forumPosts", "news", "opportunities", "tools", "materials", "reports", "notifications", "auditLogs"] as const;
        const counts = await Promise.all(names.map(async (name) => {
          if (name === "users" && userRole !== "super_admin") {
            return [name, null] as const;
          }
          try {
            const snap = await getCountFromServer(collection(database, name));
            return [name, snap.data().count] as const;
          } catch {
            return [name, null] as const;
          }
        }));
        setMetrics({
          generatedAt: new Date().toISOString(),
          collections: Object.fromEntries(counts),
          configuration: { firebaseAdmin: caps.firebaseAdmin, gemini: caps.gemini },
        });
        return;
      }
      if (!response) throw new Error(isEnRef.current ? "Unable to load metrics." : "Không thể tải chỉ số.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setMetrics(data as Metrics);
    } catch (err) { setError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to load metrics." : "Không thể tải chỉ số.")); }
    finally { setLoading(false); }
  }, [isAdmin, userRole]);
  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (isAdmin) Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, isAdmin, load]);
  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>;
  if (!isAdmin) return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"} description={isEn ? "This area is restricted to verified STP administrators." : "Khu vực này chỉ dành cho quản trị viên STP đã xác minh."}/></section>;
  return <>
    <PageHeading eyebrow="OPERATIONS" title={isEn ? "System monitoring" : "Giám sát hệ thống"} description={isEn ? "Administrative overview of collection counts and server configuration." : "Tổng quan số lượng dữ liệu và trạng thái cấu hình phía máy chủ."} action={<button className="btn btn-outline" onClick={() => void load()}><RefreshCw size={14} aria-hidden="true"/>{isEn ? "Refresh" : "Tải lại"}</button>} />
    {error && !loading && Boolean(metrics) && <div className="alert" role="status">{error}</div>}
    {loading ? <LoadingSkeleton rows={4} label={isEn ? "Loading metrics" : "Đang tải chỉ số"}/> : error && !metrics ? <ErrorState title={isEn ? "Metrics could not be loaded" : "Không thể tải chỉ số"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : !metrics ? <section className="card"><EmptyState icon={Activity} title={isEn ? "No metrics available" : "Chưa có dữ liệu giám sát"} description={isEn ? "The server did not return metrics." : "Máy chủ chưa trả về chỉ số."}/></section> : <>
      <div className="grid two-col"><section className="card card-pad"><div className="panel-head"><h2 className="section-title"><Server size={17}/> {isEn ? "Server configuration" : "Cấu hình máy chủ"}</h2></div><div className="list-row"><strong>{isEn ? "Firebase Admin" : "Firebase Admin"}</strong><span className={`badge ${metrics.configuration.firebaseAdmin ? "badge-green" : "badge-red"}`}>{metrics.configuration.firebaseAdmin ? "Configured" : "Missing"}</span></div><div className="list-row"><strong>Gemini API</strong><span className={`badge ${metrics.configuration.gemini ? "badge-green" : "badge-red"}`}>{metrics.configuration.gemini ? "Configured" : "Missing"}</span></div><p className="muted" style={{fontSize:11,marginTop:12}}>{isEn ? "Last collected" : "Cập nhật lúc"}: {new Date(metrics.generatedAt).toLocaleString(isEn ? "en-US" : "vi-VN")}</p></section><section className="card card-pad"><div className="panel-head"><h2 className="section-title"><Database size={17}/> {isEn ? "Collection overview" : "Tổng quan dữ liệu"}</h2></div><div className="grid two-col">{Object.entries(metrics.collections).map(([name,count])=><div className="stat-card" key={name}><div className="stat-top">{LABELS[name] || name}</div><div className="stat-value">{typeof count === "number" ? count.toLocaleString() : "—"}</div></div>)}</div></section></div>
      <p className="muted" style={{fontSize:11,marginTop:12}}>{isEn ? "This page reports data counts and configuration only; it is not a performance APM, error tracker, or uptime monitor." : "Trang này chỉ thống kê số bản ghi và cấu hình; chưa phải hệ thống APM, theo dõi lỗi hay giám sát uptime."}</p>
    </>}
  </>;
}
