"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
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
  where,
} from "firebase/firestore";
import {
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate, safeExternalUrl } from "@/lib/utils";

type MaterialStatus = "pending" | "published" | "rejected" | "archived";

type MaterialItem = {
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

const categories = [
  "Tất cả",
  "Giáo trình",
  "Đề thi & Ôn tập",
  "Slide & Ghi chú",
  "Lập trình",
  "Kỹ năng",
  "Khác",
];

const submissionCategories = categories.filter((c) => c !== "Tất cả");
const formats = ["PDF / Drive", "Slide", "Ghi chú", "Source code", "Video / Tham khảo"];

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function statusBadge(status: MaterialStatus) {
  if (status === "published") {
    return { label: "Đã duyệt", className: "badge badge-green", Icon: CheckCircle2 };
  }
  if (status === "rejected") {
    return { label: "Từ chối", className: "badge badge-red", Icon: XCircle };
  }
  if (status === "archived") {
    return { label: "Đã lưu trữ", className: "badge", Icon: Clock3 };
  }
  return { label: "Chờ admin duyệt", className: "badge badge-blue", Icon: Clock3 };
}

export default function MaterialsPage() {
  const { user, userRole } = useApp();
  const [items, setItems] = useState<MaterialItem[]>([]);
  const [myItems, setMyItems] = useState<MaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMine, setLoadingMine] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Tất cả");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [openForm, setOpenForm] = useState(false);
  const [title, setTitle] = useState("");
  const [submitCategory, setSubmitCategory] = useState(submissionCategories[0]);
  const [format, setFormat] = useState(formats[0]);
  const [sourceUrl, setSourceUrl] = useState("");
  const [summary, setSummary] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isAdmin = userRole === "admin" || userRole === "super_admin";

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) setSearch(initialQuery);
  }, []);

  useEffect(() => {
    let active = true;
    async function loadPublished() {
      if (!db) {
        if (active) setLoading(false);
        return;
      }
      try {
        try {
          const snap = await getDocs(
            query(collection(db, "materials"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(50)),
          );
          if (active) setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() } as MaterialItem)));
        } catch (indexErr) {
          const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
          if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
            const fallbackSnap = await getDocs(
              query(collection(db, "materials"), where("status", "==", "published"), limit(50)),
            );
            const sorted = fallbackSnap.docs
              .map((d) => ({ id: d.id, ...d.data() } as MaterialItem))
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            if (active) setItems(sorted);
          } else {
            throw indexErr;
          }
        }
      } catch (err) {
        if (active) setError("Không thể tải danh sách tài liệu từ Firestore.");
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.LIST, "materials");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadPublished();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadMySubmissions() {
      if (!db || !user || !user.emailVerified) {
        if (active) setMyItems([]);
        return;
      }
      await Promise.resolve();
      if (!active) return;
      setLoadingMine(true);
      try {
        const snap = await getDocs(
          query(collection(db, "materials"), where("authorId", "==", user.uid), limit(30)),
        );
        const sorted = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as MaterialItem))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        if (active) setMyItems(sorted);
      } catch (err) {
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.LIST, "materials");
        }
      } finally {
        if (active) setLoadingMine(false);
      }
    }
    void loadMySubmissions();
    return () => {
      active = false;
    };
  }, [user]);

  async function submitMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");

    if (!user || !db) {
      setError("Bạn cần đăng nhập để đăng tài liệu.");
      return;
    }
    if (!user.emailVerified) {
      setError("Vui lòng xác minh email trước khi đăng tài liệu.");
      return;
    }

    const cleanTitle = title.trim().slice(0, 160);
    const cleanSummary = summary.trim().slice(0, 2000);
    const cleanCategory = submitCategory.trim().slice(0, 60);
    const cleanFormat = format.trim().slice(0, 60);
    const rawUrl = sourceUrl.trim();
    const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;

    if (cleanTitle.length < 3) {
      setError("Tiêu đề tài liệu cần ít nhất 3 ký tự.");
      return;
    }
    if (cleanSummary.length < 10) {
      setError("Mô tả tài liệu cần ít nhất 10 ký tự.");
      return;
    }
    if (rawUrl && !validUrl) {
      setError("Liên kết tài liệu phải bắt đầu bằng https:// hoặc http://.");
      return;
    }

    setSubmitting(true);
    try {
      let authorName = (user.displayName || "STP Member").trim().slice(0, 60);
      try {
        const userSnap = await getDoc(doc(db, "users", user.uid));
        if (!userSnap.exists()) {
          setError("Hồ sơ thành viên đang được khởi tạo, vui lòng thử lại sau vài giây.");
          return;
        }
        const profileName = userSnap.data()?.fullName;
        if (typeof profileName === "string" && profileName.trim().length > 0) {
          authorName = profileName.trim().slice(0, 60);
        }
      } catch (err) {
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      }

      const ref = await addDoc(collection(db, "materials"), {
        title: cleanTitle,
        summary: cleanSummary,
        category: cleanCategory,
        ...(cleanFormat ? { format: cleanFormat } : {}),
        ...(validUrl ? { sourceUrl: validUrl } : {}),
        authorId: user.uid,
        authorName,
        status: "pending",
        createdAt: serverTimestamp(),
      });

      const createdItem: MaterialItem = {
        id: ref.id,
        title: cleanTitle,
        summary: cleanSummary,
        category: cleanCategory,
        ...(cleanFormat ? { format: cleanFormat } : {}),
        ...(validUrl ? { sourceUrl: validUrl } : {}),
        authorId: user.uid,
        authorName,
        status: "pending",
        createdAt: new Date(),
      };

      setMyItems((prev) => [createdItem, ...prev]);
      setTitle("");
      setSummary("");
      setSourceUrl("");
      setOpenForm(false);
      setNotice("Đã gửi tài liệu! Tài liệu đang ở trạng thái chờ quản trị viên duyệt trước khi hiển thị công khai.");
    } catch (err) {
      setError("Không thể gửi tài liệu. Vui lòng thử lại.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        handleFirestoreError(err, OperationType.CREATE, "materials");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function removeMySubmission(item: MaterialItem) {
    if (!db || !user) return;
    setDeletingId(item.id);
    setError("");
    try {
      await deleteDoc(doc(db, "materials", item.id));
      setMyItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (err) {
      setError("Không thể xóa tài liệu này.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        handleFirestoreError(err, OperationType.DELETE, `materials/${item.id}`);
      }
    } finally {
      setDeletingId(null);
    }
  }

  const filtered = useMemo(
    () =>
      items.filter(
        (x) =>
          (category === "Tất cả" || x.category === category) &&
          `${x.title} ${x.summary} ${x.category} ${x.format ?? ""} ${x.authorName}`
            .toLowerCase()
            .includes(search.toLowerCase()),
      ),
    [items, category, search],
  );

  return (
    <>
      <PageHeading
        eyebrow="STUDY MATERIALS"
        title="Tài liệu học tập"
        description="Kho giáo trình, đề cương, slide và tài liệu ôn tập do cộng đồng đóng góp và đã được quản trị viên duyệt."
        action={
          <div className="toolbar">
            {isAdmin && (
              <Link href="/admin?tab=materials" className="btn btn-outline">
                Duyệt tài liệu
              </Link>
            )}
            <button type="button" className="btn btn-primary" onClick={() => setOpenForm((v) => !v)}>
              <Plus size={15} />
              Đăng tài liệu
            </button>
          </div>
        }
      />

      {openForm && (
        <section className="card card-pad" style={{ marginBottom: 18 }}>
          <div className="panel-head">
            <div>
              <h2 className="section-title">Đóng góp tài liệu mới</h2>
              <p className="section-subtitle">
                Tài liệu sau khi gửi sẽ ở trạng thái chờ duyệt và chỉ hiển thị công khai sau khi admin xác nhận.
              </p>
            </div>
            <span className="badge badge-blue">Chờ duyệt trước khi đăng</span>
          </div>

          <form onSubmit={submitMaterial}>
            <div className="field">
              <label htmlFor="material-title">Tiêu đề tài liệu</label>
              <input
                id="material-title"
                required
                minLength={3}
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Tổng hợp đề thi Cấu trúc dữ liệu & Giải thuật"
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="material-category">Danh mục</label>
                <select
                  id="material-category"
                  value={submitCategory}
                  onChange={(e) => setSubmitCategory(e.target.value)}
                >
                  {submissionCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="material-format">Định dạng</label>
                <select id="material-format" value={format} onChange={(e) => setFormat(e.target.value)}>
                  {formats.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="material-url">Liên kết tài liệu (Google Drive, GitHub, OneDrive...)</label>
              <input
                id="material-url"
                type="url"
                maxLength={2048}
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
              />
            </div>

            <div className="field">
              <label htmlFor="material-summary">Mô tả nội dung</label>
              <textarea
                id="material-summary"
                rows={4}
                required
                minLength={10}
                maxLength={2000}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Mô tả môn học, học kỳ, nội dung chính và lưu ý khi sử dụng tài liệu..."
              />
            </div>

            <div className="toolbar">
              <button className="btn btn-primary" type="submit" disabled={submitting}>
                <Send size={14} />
                {submitting ? "Đang gửi..." : "Gửi chờ duyệt"}
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setOpenForm(false)} disabled={submitting}>
                Hủy
              </button>
            </div>
          </form>
        </section>
      )}

      {error && <div className="alert">{error}</div>}
      {notice && <div className="alert success">{notice}</div>}

      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="toolbar">
          <div className="search-wrap">
            <Search size={16} />
            <input
              className="search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm giáo trình, đề cương, slide, tác giả..."
            />
          </div>
          <SlidersHorizontal size={17} color="var(--muted)" />
        </div>
        <div className="toolbar" style={{ marginTop: 13 }}>
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`btn ${category === c ? "btn-primary" : "btn-outline"}`}
              style={{ minHeight: 33, padding: "0 12px" }}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="card card-pad">Đang tải danh sách tài liệu...</div>
      ) : filtered.length === 0 ? (
        <section className="card">
          <EmptyState
            icon={BookOpen}
            title="Chưa có tài liệu được duyệt"
            description="Hãy đóng góp tài liệu hữu ích bằng nút Đăng tài liệu. Tài liệu sẽ hiển thị tại đây sau khi quản trị viên duyệt."
          />
        </section>
      ) : (
        <div className="grid two-col">
          {filtered.map((item) => {
            const safeUrl = safeExternalUrl(item.sourceUrl);
            return (
              <article className="card item-card" key={item.id} id={item.id}>
                <div className="item-meta">
                  <span className="badge badge-blue">{item.category}</span>
                  <span className="badge badge-green">Đã duyệt</span>
                  <span>·</span>
                  <span>{item.authorName}</span>
                </div>
                <h3>{item.title}</h3>
                <p>{item.summary}</p>
                <div className="item-footer">
                  <span>{item.format || "Tài liệu tham khảo"}</span>
                  <span>
                    <CalendarClock size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
                    {formatDate(item.createdAt)}
                  </span>
                </div>
                <div className="toolbar" style={{ marginTop: 14 }}>
                  <BookmarkButton itemId={item.id} itemType="material" title={item.title} path="/materials" category={item.category} />
                  {safeUrl && (
                    <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                      Mở tài liệu <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {user && user.emailVerified && (myItems.length > 0 || loadingMine) && (
        <section className="card card-pad" style={{ marginTop: 22 }}>
          <div className="panel-head">
            <div>
              <h2 className="section-title">Tài liệu bạn đã gửi</h2>
              <p className="section-subtitle">Theo dõi trạng thái xét duyệt từ quản trị viên STP</p>
            </div>
            <span className="badge">{myItems.length} tài liệu</span>
          </div>

          {loadingMine ? (
            <p className="muted" style={{ margin: 0 }}>Đang tải tài liệu của bạn...</p>
          ) : (
            <div className="list">
              {myItems.map((item) => {
                const badge = statusBadge(item.status);
                const StatusIcon = badge.Icon;
                const safeUrl = safeExternalUrl(item.sourceUrl);
                const canDelete = item.status === "pending" || item.status === "rejected";
                return (
                  <div className="list-row" key={item.id}>
                    <div className="list-icon">
                      <StatusIcon size={17} />
                    </div>
                    <div className="list-main">
                      <div className="toolbar" style={{ justifyContent: "space-between", gap: 8 }}>
                        <strong>{item.title}</strong>
                        <span className={badge.className}>{badge.label}</span>
                      </div>
                      <p>
                        {item.category}
                        {item.format ? ` · ${item.format}` : ""} · Gửi ngày {formatDate(item.createdAt)}
                      </p>
                      {item.reviewNote && (
                        <p style={{ color: "var(--red)", marginTop: 4 }}>Ghi chú duyệt: {item.reviewNote}</p>
                      )}
                      <div className="toolbar" style={{ marginTop: 8 }}>
                        {safeUrl && (
                          <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                            Xem liên kết <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
                          </a>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="btn btn-danger"
                            style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                            disabled={deletingId === item.id}
                            onClick={() => void removeMySubmission(item)}
                          >
                            <Trash2 size={12} />
                            {deletingId === item.id ? "Đang xóa..." : "Rút lại"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <div className="notice" style={{ marginTop: 18 }}>
        Mọi tài liệu do thành viên đóng góp đều phải chờ quản trị viên kiểm duyệt trước khi hiển thị công khai. Vui lòng chia sẻ nguồn học liệu hợp lệ và không chứa mã độc.
      </div>
    </>
  );
}
