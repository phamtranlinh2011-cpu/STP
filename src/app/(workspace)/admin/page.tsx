"use client";

import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import {
  ArrowUpRight,
  BookOpen,
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  Plus,
  ShieldAlert,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { logAdminAction } from "@/lib/audit-client";

type AdminTab = "materials" | "tools" | "opportunities";
type MaterialStatus = "pending" | "published" | "rejected" | "archived";

type MaterialRecord = {
  id: string;
  title: string;
  summary: string;
  category: string;
  format?: string;
  sourceUrl?: string;
  authorId: string;
  authorName: string;
  reviewNote?: string;
  status: MaterialStatus;
  createdAt?: unknown;
};

type ToolRecord = {
  id: string;
  title: string;
  summary: string;
  category: string;
  pricing?: string;
  sourceUrl?: string;
  verified?: boolean;
  status: "draft" | "published" | "archived";
  createdAt?: unknown;
};

type OpportunityRecord = {
  id: string;
  title: string;
  summary: string;
  category: string;
  reward?: string;
  sourceUrl?: string;
  verified?: boolean;
  status: "draft" | "published" | "archived";
  createdAt?: unknown;
};

const TOOL_CATEGORIES = ["Học tập", "Lập trình", "AI & Tự động hóa", "Thiết kế", "Tiện ích"];
const OPP_CATEGORIES = ["Freelance", "Part-time", "Cuộc thi", "Bounty", "Học bổng", "Thực tập"];

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function materialStatusInfo(status: MaterialStatus) {
  if (status === "published") return { label: "Đã duyệt", className: "badge badge-green" };
  if (status === "rejected") return { label: "Đã từ chối", className: "badge badge-red" };
  if (status === "archived") return { label: "Lưu trữ", className: "badge" };
  return { label: "Chờ duyệt", className: "badge badge-blue" };
}

function AdminPageInner() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab");
  const { user, authLoading, userRole } = useApp();
  const [role, setRole] = useState<string | undefined>();
  const [checkingRole, setCheckingRole] = useState(true);
  const [activeTab, setActiveTab] = useState<AdminTab>(
    initialTab === "tools" || initialTab === "opportunities" || initialTab === "materials" ? initialTab : "materials",
  );
  const [materialFilter, setMaterialFilter] = useState<"all" | MaterialStatus>("pending");

  const [materials, setMaterials] = useState<MaterialRecord[]>([]);
  const [tools, setTools] = useState<ToolRecord[]>([]);
  const [opportunities, setOpportunities] = useState<OpportunityRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  // Tool creation form
  const [toolTitle, setToolTitle] = useState("");
  const [toolCategory, setToolCategory] = useState(TOOL_CATEGORIES[0]);
  const [toolPricing, setToolPricing] = useState("Miễn phí");
  const [toolUrl, setToolUrl] = useState("");
  const [toolSummary, setToolSummary] = useState("");
  const [creatingTool, setCreatingTool] = useState(false);

  // Opportunity creation form
  const [oppTitle, setOppTitle] = useState("");
  const [oppCategory, setOppCategory] = useState(OPP_CATEGORIES[0]);
  const [oppReward, setOppReward] = useState("");
  const [oppUrl, setOppUrl] = useState("");
  const [oppSummary, setOppSummary] = useState("");
  const [creatingOpp, setCreatingOpp] = useState(false);

  useEffect(() => {
    let active = true;

    async function check() {
      if (authLoading) return;
      setCheckingRole(true);

      if (!user || !user.emailVerified) {
        if (active) {
          setRole(undefined);
          setCheckingRole(false);
        }
        return;
      }

      try {
        const token = await user.getIdTokenResult();
        let nextRole = token.claims.mustChangePassword === true ? undefined : typeof token.claims.role === "string" ? token.claims.role : undefined;
        if (!nextRole && token.claims.mustChangePassword !== true && db) {
          try {
            const adminSnap = await getDoc(doc(db, "admins", user.uid));
            const dbRole = adminSnap.data()?.role;
            if (dbRole === "admin" || dbRole === "super_admin") {
              nextRole = dbRole;
            }
          } catch {
            // No admins doc for non-admin accounts.
          }
        }
        if (active) {
          setRole(nextRole);
        }
      } catch {
        if (active) setRole(undefined);
      } finally {
        if (active) setCheckingRole(false);
      }
    }

    void check();
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  const effectiveRole = role || userRole || undefined;
  const hasAdminAccess = effectiveRole === "admin" || effectiveRole === "super_admin";

  useEffect(() => {
    let active = true;
    async function loadAdminData() {
      if (!db || !hasAdminAccess || checkingRole) return;
      await Promise.resolve();
      if (!active) return;
      setLoadingData(true);
      setError("");
      try {
        const fetchList = async <T extends { createdAt?: unknown }>(name: string) => {
          try {
            const snap = await getDocs(query(collection(db!, name), orderBy("createdAt", "desc"), limit(50)));
            return snap.docs.map((d) => ({ id: d.id, ...d.data() } as T & { id: string }));
          } catch (indexErr) {
            const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
            if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
              const snap = await getDocs(query(collection(db!, name), limit(50)));
              return snap.docs
                .map((d) => ({ id: d.id, ...d.data() } as T & { id: string }))
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            }
            throw indexErr;
          }
        };

        const [matRows, toolRows, oppRows] = await Promise.all([
          fetchList<MaterialRecord>("materials"),
          fetchList<ToolRecord>("tools"),
          fetchList<OpportunityRecord>("opportunities"),
        ]);
        if (active) {
          setMaterials(matRows);
          setTools(toolRows);
          setOpportunities(oppRows);
        }
      } catch (err) {
        if (active) setError("Không thể tải dữ liệu quản trị từ Firestore.");
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.LIST, "materials");
        }
      } finally {
        if (active) setLoadingData(false);
      }
    }
    void loadAdminData();
    return () => {
      active = false;
    };
  }, [hasAdminAccess, checkingRole]);

  async function moderateMaterial(item: MaterialRecord, nextStatus: MaterialStatus) {
    if (!db) return;
    setBusyId(item.id);
    setError("");
    setMessage("");
    const note = (reviewNotes[item.id] ?? "").trim().slice(0, 500);
    try {
      await updateDoc(doc(db, "materials", item.id), {
        status: nextStatus,
        ...(note ? { reviewNote: note } : {}),
        updatedAt: serverTimestamp(),
      });
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === item.id ? { ...m, status: nextStatus, ...(note ? { reviewNote: note } : {}) } : m,
        ),
      );
      await logAdminAction(`material.${nextStatus}`, "material", item.id, `Changed material status: ${item.title}`);
      setMessage(
        nextStatus === "published"
          ? `Đã duyệt và xuất bản "${item.title}".`
          : nextStatus === "rejected"
            ? `Đã từ chối "${item.title}".`
            : `Đã cập nhật trạng thái "${item.title}".`,
      );
    } catch (err) {
      setError("Không thể cập nhật trạng thái tài liệu.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        handleFirestoreError(err, OperationType.UPDATE, `materials/${item.id}`);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function removeItem(colName: "materials" | "tools" | "opportunities", id: string, titleText: string) {
    if (!db) return;
    setBusyId(id);
    setError("");
    setMessage("");
    try {
      await deleteDoc(doc(db, colName, id));
      if (colName === "materials") setMaterials((prev) => prev.filter((x) => x.id !== id));
      if (colName === "tools") setTools((prev) => prev.filter((x) => x.id !== id));
      if (colName === "opportunities") setOpportunities((prev) => prev.filter((x) => x.id !== id));
      await logAdminAction(`${colName}.delete`, colName.slice(0, -1), id, `Deleted ${colName}: ${titleText}`);
      setMessage(`Đã xóa "${titleText}".`);
    } catch (err) {
      setError("Không thể xóa mục này.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        handleFirestoreError(err, OperationType.DELETE, `${colName}/${id}`);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function createTool(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) return;
    setError("");
    setMessage("");

    const cleanTitle = toolTitle.trim().slice(0, 160);
    const cleanSummary = toolSummary.trim().slice(0, 2000);
    const cleanCategory = toolCategory.trim().slice(0, 60);
    const cleanPricing = toolPricing.trim().slice(0, 120);
    const rawUrl = toolUrl.trim();
    const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;

    if (cleanTitle.length < 3 || cleanSummary.length < 10) {
      setError("Tên tool cần ít nhất 3 ký tự và mô tả ít nhất 10 ký tự.");
      return;
    }
    if (rawUrl && !validUrl) {
      setError("URL công cụ phải bắt đầu bằng https:// hoặc http://.");
      return;
    }

    setCreatingTool(true);
    try {
      const ref = await addDoc(collection(db, "tools"), {
        title: cleanTitle,
        summary: cleanSummary,
        category: cleanCategory,
        ...(cleanPricing ? { pricing: cleanPricing } : {}),
        ...(validUrl ? { sourceUrl: validUrl } : {}),
        verified: true,
        status: "published",
        createdAt: serverTimestamp(),
      });
      setTools((prev) => [
        {
          id: ref.id,
          title: cleanTitle,
          summary: cleanSummary,
          category: cleanCategory,
          ...(cleanPricing ? { pricing: cleanPricing } : {}),
          ...(validUrl ? { sourceUrl: validUrl } : {}),
          verified: true,
          status: "published",
          createdAt: new Date(),
        },
        ...prev,
      ]);
      setToolTitle("");
      setToolUrl("");
      setToolSummary("");
      await logAdminAction("tool.create", "tool", ref.id, `Created tool: ${cleanTitle}`);
      setMessage(`Đã đăng tool "${cleanTitle}" lên trang Tool.`);
    } catch (err) {
      setError("Không thể tạo tool mới.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        handleFirestoreError(err, OperationType.CREATE, "tools");
      }
    } finally {
      setCreatingTool(false);
    }
  }

  async function createOpportunity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) return;
    setError("");
    setMessage("");

    const cleanTitle = oppTitle.trim().slice(0, 160);
    const cleanSummary = oppSummary.trim().slice(0, 2000);
    const cleanCategory = oppCategory.trim().slice(0, 60);
    const cleanReward = oppReward.trim().slice(0, 120);
    const rawUrl = oppUrl.trim();
    const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;

    if (cleanTitle.length < 3 || cleanSummary.length < 10) {
      setError("Tiêu đề cơ hội cần ít nhất 3 ký tự và mô tả ít nhất 10 ký tự.");
      return;
    }
    if (rawUrl && !validUrl) {
      setError("URL cơ hội phải bắt đầu bằng https:// hoặc http://.");
      return;
    }

    setCreatingOpp(true);
    try {
      const ref = await addDoc(collection(db, "opportunities"), {
        title: cleanTitle,
        summary: cleanSummary,
        category: cleanCategory,
        ...(cleanReward ? { reward: cleanReward } : {}),
        ...(validUrl ? { sourceUrl: validUrl } : {}),
        verified: true,
        status: "published",
        createdAt: serverTimestamp(),
      });
      setOpportunities((prev) => [
        {
          id: ref.id,
          title: cleanTitle,
          summary: cleanSummary,
          category: cleanCategory,
          ...(cleanReward ? { reward: cleanReward } : {}),
          ...(validUrl ? { sourceUrl: validUrl } : {}),
          verified: true,
          status: "published",
          createdAt: new Date(),
        },
        ...prev,
      ]);
      setOppTitle("");
      setOppReward("");
      setOppUrl("");
      setOppSummary("");
      await logAdminAction("opportunity.create", "opportunity", ref.id, `Created opportunity: ${cleanTitle}`);
      setMessage(`Đã đăng cơ hội "${cleanTitle}" lên trang Kiếm tiền.`);
    } catch (err) {
      setError("Không thể tạo cơ hội mới.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        handleFirestoreError(err, OperationType.CREATE, "opportunities");
      }
    } finally {
      setCreatingOpp(false);
    }
  }

  const pendingCount = useMemo(() => materials.filter((m) => m.status === "pending").length, [materials]);
  const filteredMaterials = useMemo(
    () => (materialFilter === "all" ? materials : materials.filter((m) => m.status === materialFilter)),
    [materials, materialFilter],
  );

  return (
    <>
      <PageHeading
        eyebrow="CONTROL CENTER"
        title="Quản trị STP"
        description="Kiểm duyệt tài liệu do thành viên gửi lên, quản lý Tool và đăng tải cơ hội mới cho cộng đồng."
      />
      {checkingRole ? (
        <div className="card card-pad">Đang kiểm tra quyền...</div>
      ) : !hasAdminAccess ? (
        <section className="card card-pad" style={{ textAlign: "center", padding: 42 }}>
          <ShieldAlert size={34} color="var(--red)" />
          <h2 className="section-title" style={{ marginTop: 12 }}>Không có quyền truy cập</h2>
          <p className="muted">Khu vực này chỉ dành cho tài khoản quản trị viên STP đã xác minh.</p>
        </section>
      ) : (
        <>
          <div className="grid three-col" style={{ marginBottom: 20 }}>
            <section className="card card-pad">
              <div className="stat-top">
                <span>Tài liệu chờ duyệt</span>
                <span className="stat-icon"><Clock3 size={17} /></span>
              </div>
              <div className="stat-value">{pendingCount}</div>
              <div className="stat-foot">Tổng {materials.length} tài liệu đã gửi</div>
            </section>
            <section className="card card-pad">
              <div className="stat-top">
                <span>Tool đang hiển thị</span>
                <span className="stat-icon"><Wrench size={17} /></span>
              </div>
              <div className="stat-value">{tools.filter((x) => x.status === "published").length}</div>
              <div className="stat-foot">Tổng {tools.length} công cụ</div>
            </section>
            <section className="card card-pad">
              <div className="stat-top">
                <span>Cơ hội đang mở</span>
                <span className="stat-icon"><BriefcaseBusiness size={17} /></span>
              </div>
              <div className="stat-value">{opportunities.filter((x) => x.status === "published").length}</div>
              <div className="stat-foot">Tổng {opportunities.length} cơ hội</div>
            </section>
          </div>

          <div className="toolbar" style={{ marginBottom: 18, flexWrap: "wrap" }}>
            <Link className="btn btn-outline" href="/admin/news">Tin tức</Link>
            <Link className="btn btn-outline" href="/admin/reports">Báo cáo</Link>
            <Link className="btn btn-outline" href="/admin/audit">Audit log</Link>
            <Link className="btn btn-outline" href="/admin/notifications">Thông báo</Link>
            <Link className="btn btn-outline" href="/admin/deletion-requests">Yêu cầu xóa tài khoản</Link>
            <Link className="btn btn-outline" href="/admin/monitoring">Giám sát</Link>
            {effectiveRole === "super_admin" && <Link className="btn btn-outline" href="/admin/users">Thành viên</Link>}
          </div>
          <div className="toolbar" style={{ marginBottom: 18 }}>
            <button
              type="button"
              className={`btn ${activeTab === "materials" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setActiveTab("materials")}
            >
              <BookOpen size={15} />
              Duyệt tài liệu {pendingCount > 0 ? `(${pendingCount})` : ""}
            </button>
            <button
              type="button"
              className={`btn ${activeTab === "tools" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setActiveTab("tools")}
            >
              <Wrench size={15} />
              Quản lý Tool
            </button>
            <button
              type="button"
              className={`btn ${activeTab === "opportunities" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setActiveTab("opportunities")}
            >
              <BriefcaseBusiness size={15} />
              Quản lý Kiếm tiền
            </button>
          </div>

          {error && <div className="alert">{error}</div>}
          {message && <div className="alert success">{message}</div>}

          {activeTab === "materials" && (
            <section className="card card-pad">
              <div className="panel-head">
                <div>
                  <h2 className="section-title">Kiểm duyệt tài liệu cộng đồng</h2>
                  <p className="section-subtitle">
                    Tài liệu thành viên gửi lên mặc định chờ duyệt và chỉ hiển thị ở trang Tài liệu sau khi bạn xác nhận.
                  </p>
                </div>
                <div className="toolbar">
                  {(["pending", "published", "rejected", "all"] as const).map((statusKey) => (
                    <button
                      key={statusKey}
                      type="button"
                      className={`btn ${materialFilter === statusKey ? "btn-primary" : "btn-outline"}`}
                      style={{ minHeight: 32, padding: "0 11px" }}
                      onClick={() => setMaterialFilter(statusKey)}
                    >
                      {statusKey === "pending"
                        ? `Chờ duyệt (${pendingCount})`
                        : statusKey === "published"
                          ? "Đã duyệt"
                          : statusKey === "rejected"
                            ? "Từ chối"
                            : "Tất cả"}
                    </button>
                  ))}
                </div>
              </div>

              {loadingData ? (
                <p className="muted">Đang tải danh sách tài liệu...</p>
              ) : filteredMaterials.length === 0 ? (
                <EmptyState
                  icon={BookOpen}
                  title="Không có tài liệu trong mục này"
                  description="Khi thành viên gửi tài liệu mới, danh sách chờ duyệt sẽ hiển thị tại đây."
                />
              ) : (
                <div className="grid">
                  {filteredMaterials.map((item) => {
                    const badge = materialStatusInfo(item.status);
                    const safeUrl = safeExternalUrl(item.sourceUrl);
                    const isBusy = busyId === item.id;
                    return (
                      <article className="card item-card" key={item.id} style={{ boxShadow: "none" }}>
                        <div className="item-meta">
                          <span className={badge.className}>{badge.label}</span>
                          <span className="badge badge-blue">{item.category}</span>
                          {item.format && <span className="badge">{item.format}</span>}
                          <span>·</span>
                          <span>Người gửi: {item.authorName}</span>
                          <span>·</span>
                          <span>{formatDate(item.createdAt)}</span>
                        </div>
                        <h3>{item.title}</h3>
                        <p style={{ whiteSpace: "pre-wrap" }}>{item.summary}</p>
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-link"
                            style={{ display: "inline-block", marginTop: 10 }}
                          >
                            Kiểm tra liên kết tài liệu <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} />
                          </a>
                        )}
                        <div className="field" style={{ marginTop: 14, marginBottom: 10 }}>
                          <label htmlFor={`note-${item.id}`}>Ghi chú duyệt (tùy chọn)</label>
                          <input
                            id={`note-${item.id}`}
                            maxLength={500}
                            value={reviewNotes[item.id] ?? item.reviewNote ?? ""}
                            onChange={(e) => setReviewNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                            placeholder="Nhập lý do từ chối hoặc ghi chú cho thành viên..."
                          />
                        </div>
                        <div className="toolbar">
                          {item.status !== "published" && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={isBusy}
                              onClick={() => void moderateMaterial(item, "published")}
                            >
                              <CheckCircle2 size={14} />
                              Duyệt đăng
                            </button>
                          )}
                          {item.status !== "rejected" && (
                            <button
                              type="button"
                              className="btn btn-outline"
                              disabled={isBusy}
                              onClick={() => void moderateMaterial(item, "rejected")}
                            >
                              <XCircle size={14} />
                              Từ chối
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={isBusy}
                            onClick={() => void removeItem("materials", item.id, item.title)}
                          >
                            <Trash2 size={14} />
                            Xóa
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {activeTab === "tools" && (
            <div className="grid two-col">
              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">Danh sách Tool ({tools.length})</h2>
                    <p className="section-subtitle">Hiển thị tại trang Tool trong workspace</p>
                  </div>
                </div>
                {loadingData ? (
                  <p className="muted">Đang tải...</p>
                ) : tools.length === 0 ? (
                  <EmptyState
                    icon={Wrench}
                    title="Chưa có tool nào"
                    description="Dùng biểu mẫu bên cạnh để đăng tool đầu tiên."
                  />
                ) : (
                  <div className="list">
                    {tools.map((item) => {
                      const safeUrl = safeExternalUrl(item.sourceUrl);
                      return (
                        <div className="list-row" key={item.id}>
                          <div className="list-icon"><Wrench size={17} /></div>
                          <div className="list-main">
                            <div className="toolbar" style={{ justifyContent: "space-between" }}>
                              <strong>{item.title}</strong>
                              <span className="badge badge-blue">{item.category}</span>
                            </div>
                            <p>{item.summary}</p>
                            <div className="toolbar" style={{ marginTop: 8 }}>
                              <span className="badge">{item.pricing || "Xem chi tiết"}</span>
                              {safeUrl && (
                                <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                                  Mở link <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
                                </a>
                              )}
                              <button
                                type="button"
                                className="btn btn-danger"
                                style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                                disabled={busyId === item.id}
                                onClick={() => void removeItem("tools", item.id, item.title)}
                              >
                                <Trash2 size={12} />
                                Xóa
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">Thêm Tool mới</h2>
                    <p className="section-subtitle">Xuất bản ngay lên trang Tool</p>
                  </div>
                </div>
                <form onSubmit={createTool}>
                  <div className="field">
                    <label htmlFor="tool-title">Tên công cụ</label>
                    <input
                      id="tool-title"
                      required
                      minLength={3}
                      maxLength={160}
                      value={toolTitle}
                      onChange={(e) => setToolTitle(e.target.value)}
                      placeholder="Ví dụ: Notion Student Plus"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="tool-category">Danh mục</label>
                    <select id="tool-category" value={toolCategory} onChange={(e) => setToolCategory(e.target.value)}>
                      {TOOL_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="tool-pricing">Chi phí / Gói</label>
                    <input
                      id="tool-pricing"
                      maxLength={120}
                      value={toolPricing}
                      onChange={(e) => setToolPricing(e.target.value)}
                      placeholder="Miễn phí cho sinh viên"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="tool-url">Liên kết chính thức</label>
                    <input
                      id="tool-url"
                      type="url"
                      maxLength={2048}
                      value={toolUrl}
                      onChange={(e) => setToolUrl(e.target.value)}
                      placeholder="https://..."
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="tool-summary">Mô tả công cụ</label>
                    <textarea
                      id="tool-summary"
                      rows={4}
                      required
                      minLength={10}
                      maxLength={2000}
                      value={toolSummary}
                      onChange={(e) => setToolSummary(e.target.value)}
                      placeholder="Công cụ giúp ích gì cho việc học và thực hành..."
                    />
                  </div>
                  <button className="btn btn-primary" type="submit" style={{ width: "100%" }} disabled={creatingTool}>
                    <Plus size={15} />
                    {creatingTool ? "Đang đăng..." : "Đăng Tool"}
                  </button>
                </form>
              </section>
            </div>
          )}

          {activeTab === "opportunities" && (
            <div className="grid two-col">
              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">Cơ hội đã đăng ({opportunities.length})</h2>
                    <p className="section-subtitle">Hiển thị tại trang Kiếm tiền</p>
                  </div>
                </div>
                {loadingData ? (
                  <p className="muted">Đang tải...</p>
                ) : opportunities.length === 0 ? (
                  <EmptyState
                    icon={BriefcaseBusiness}
                    title="Chưa có cơ hội nào"
                    description="Dùng biểu mẫu bên cạnh để đăng cơ hội đầu tiên."
                  />
                ) : (
                  <div className="list">
                    {opportunities.map((item) => {
                      const safeUrl = safeExternalUrl(item.sourceUrl);
                      return (
                        <div className="list-row" key={item.id}>
                          <div className="list-icon"><BriefcaseBusiness size={17} /></div>
                          <div className="list-main">
                            <div className="toolbar" style={{ justifyContent: "space-between" }}>
                              <strong>{item.title}</strong>
                              <span className="badge badge-blue">{item.category}</span>
                            </div>
                            <p>{item.summary}</p>
                            <div className="toolbar" style={{ marginTop: 8 }}>
                              <span className="badge">{item.reward || "Xem chi tiết"}</span>
                              {safeUrl && (
                                <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                                  Mở link <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
                                </a>
                              )}
                              <button
                                type="button"
                                className="btn btn-danger"
                                style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                                disabled={busyId === item.id}
                                onClick={() => void removeItem("opportunities", item.id, item.title)}
                              >
                                <Trash2 size={12} />
                                Xóa
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">Thêm cơ hội mới</h2>
                    <p className="section-subtitle">Xuất bản lên trang Kiếm tiền & cơ hội</p>
                  </div>
                </div>
                <form onSubmit={createOpportunity}>
                  <div className="field">
                    <label htmlFor="opp-title">Tiêu đề cơ hội</label>
                    <input
                      id="opp-title"
                      required
                      minLength={3}
                      maxLength={160}
                      value={oppTitle}
                      onChange={(e) => setOppTitle(e.target.value)}
                      placeholder="Ví dụ: Học bổng Kỹ sư tài năng 2026"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="opp-category">Danh mục</label>
                    <select id="opp-category" value={oppCategory} onChange={(e) => setOppCategory(e.target.value)}>
                      {OPP_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="opp-reward">Phần thưởng / Mức hỗ trợ</label>
                    <input
                      id="opp-reward"
                      maxLength={120}
                      value={oppReward}
                      onChange={(e) => setOppReward(e.target.value)}
                      placeholder="Ví dụ: 5.000.000đ / Học bổng 100%"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="opp-url">Nguồn chính thức</label>
                    <input
                      id="opp-url"
                      type="url"
                      maxLength={2048}
                      value={oppUrl}
                      onChange={(e) => setOppUrl(e.target.value)}
                      placeholder="https://..."
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="opp-summary">Mô tả chi tiết</label>
                    <textarea
                      id="opp-summary"
                      rows={4}
                      required
                      minLength={10}
                      maxLength={2000}
                      value={oppSummary}
                      onChange={(e) => setOppSummary(e.target.value)}
                      placeholder="Điều kiện tham gia, quyền lợi và thông tin quan trọng..."
                    />
                  </div>
                  <button className="btn btn-primary" type="submit" style={{ width: "100%" }} disabled={creatingOpp}>
                    <Plus size={15} />
                    {creatingOpp ? "Đang đăng..." : "Đăng cơ hội"}
                  </button>
                </form>
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="card card-pad">Đang tải khu vực quản trị...</div>}>
      <AdminPageInner />
    </Suspense>
  );
}
