"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  startAfter,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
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
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { ensureClientMemberOnboarding } from "@/lib/firebase/onboarding";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { getHashTargetPage, includeSearchTarget, useSearchTargetHighlight } from "@/lib/search-target";
import { normalizeSearchText } from "@/lib/search-index.mjs";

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

function localizeMaterialLabel(value: string, isEn: boolean) {
  if (!isEn) return value;
  const labels: Record<string, string> = { "Giáo trình": "Textbooks", "Đề thi & Ôn tập": "Exams & Revision", "Slide & Ghi chú": "Slides & Notes", "Lập trình": "Programming", "Kỹ năng": "Skills", "Khác": "Other", "Ghi chú": "Notes", "Tài liệu tham khảo": "Reference material" };
  return labels[value] || value;
}

function statusBadge(status: MaterialStatus, isEn: boolean) {
  if (status === "published") return { label: isEn ? "Approved" : "Đã duyệt", className: "badge badge-green", Icon: CheckCircle2 };
  if (status === "rejected") return { label: isEn ? "Rejected" : "Từ chối", className: "badge badge-red", Icon: XCircle };
  if (status === "archived") return { label: isEn ? "Archived" : "Đã lưu trữ", className: "badge", Icon: Clock3 };
  return { label: isEn ? "Pending review" : "Chờ admin duyệt", className: "badge badge-blue", Icon: Clock3 };
}

const MATERIALS_PAGE_SIZE = 8;
const MATERIALS_BATCH_SIZE = 40;
const MY_MATERIALS_PAGE_SIZE = 5;

export default function MaterialsPage() {
  const { user, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [items, setItems] = useState<MaterialItem[]>([]);
  const [myItems, setMyItems] = useState<MaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [myPage, setMyPage] = useState(1);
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
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const myListTopRef = useRef<HTMLElement | null>(null);

  const isAdmin = userRole === "admin" || userRole === "super_admin";

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) Promise.resolve().then(() => setSearch(initialQuery));
  }, []);

  const loadPublished = useCallback(async () => {
    await Promise.resolve();
    if (!db) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    lastDocRef.current = null;
    setHasMore(false);
    try {
      let rows: MaterialItem[];
      try {
        const snap = await getDocs(
          query(collection(db, "materials"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(MATERIALS_BATCH_SIZE)),
        );
        rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MaterialItem));
        lastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
        setHasMore(snap.docs.length === MATERIALS_BATCH_SIZE);
      } catch (indexErr) {
        const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
        if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
          const fallbackSnap = await getDocs(
            query(collection(db, "materials"), where("status", "==", "published"), limit(MATERIALS_BATCH_SIZE)),
          );
          rows = fallbackSnap.docs
            .map((d) => ({ id: d.id, ...d.data() } as MaterialItem))
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        } else {
          throw indexErr;
        }
      }
      try {
        rows = await includeSearchTarget(db, "materials", rows);
      } catch {
        /* Search result target is optional; keep the feed usable. */
      }
      setItems(rows);
      const targetPage = getHashTargetPage(rows, MATERIALS_PAGE_SIZE);
      if (targetPage) setPage(targetPage);
    } catch (err) {
      setError(isEnRef.current ? "Unable to load materials from Firestore." : "Không thể tải danh sách tài liệu từ Firestore.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.LIST, "materials");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMorePublished = useCallback(async () => {
    if (!db || !lastDocRef.current || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const snap = await getDocs(
        query(
          collection(db, "materials"),
          where("status", "==", "published"),
          orderBy("createdAt", "desc"),
          startAfter(lastDocRef.current),
          limit(MATERIALS_BATCH_SIZE),
        ),
      );
      lastDocRef.current = snap.docs[snap.docs.length - 1] ?? lastDocRef.current;
      setHasMore(snap.docs.length === MATERIALS_BATCH_SIZE);
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MaterialItem));
      if (rows.length > 0) {
        setItems((current) => {
          const seen = new Set(current.map((item) => item.id));
          const appended = rows.filter((item) => !seen.has(item.id));
          return appended.length > 0 ? [...current, ...appended] : current;
        });
      }
    } catch (err) {
      setError(isEnRef.current ? "Unable to load more materials." : "Không thể tải thêm tài liệu cũ hơn.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.LIST, "materials");
      }
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadPublished();
    });
    return () => { active = false; };
  }, [loadPublished]);

  useEffect(() => {
    let active = true;
    async function loadMySubmissions() {
      await Promise.resolve();
      if (!db || !user || !user.emailVerified) {
        if (active) setMyItems([]);
        return;
      }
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
          logFirestoreError(err, OperationType.LIST, "materials");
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
      setError(isEn ? "Please sign in to submit a material." : "Bạn cần đăng nhập để đăng tài liệu.");
      return;
    }
    if (!user.emailVerified) {
      setError(isEn ? "Verify your email before submitting a material." : "Vui lòng xác minh email trước khi đăng tài liệu.");
      return;
    }

    const cleanTitle = title.trim().slice(0, 160);
    const cleanSummary = summary.trim().slice(0, 2000);
    const cleanCategory = submitCategory.trim().slice(0, 60);
    const cleanFormat = format.trim().slice(0, 60);
    const rawUrl = sourceUrl.trim();
    const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;

    if (cleanTitle.length < 3) {
      setError(isEn ? "The material title must contain at least 3 characters." : "Tiêu đề tài liệu cần ít nhất 3 ký tự.");
      return;
    }
    if (cleanSummary.length < 10) {
      setError(isEn ? "The summary must contain at least 10 characters." : "Mô tả tài liệu cần ít nhất 10 ký tự.");
      return;
    }
    if (rawUrl && !validUrl) {
      setError(isEn ? "The material link must start with https:// or http://." : "Liên kết tài liệu phải bắt đầu bằng https:// hoặc http://.");
      return;
    }

    setSubmitting(true);
    try {
      let authorName = (user.displayName || "STP Member").trim().slice(0, 60);
      try {
        let userSnap = await getDoc(doc(db, "users", user.uid));
        if (!userSnap.exists()) {
          await ensureClientMemberOnboarding(db, user);
          userSnap = await getDoc(doc(db, "users", user.uid));
        }
        if (!userSnap.exists()) {
          setError(isEn ? "Your member profile is still being created. Please try again in a few seconds." : "Hồ sơ thành viên đang được khởi tạo, vui lòng thử lại sau vài giây.");
          return;
        }
        const profileName = userSnap.data()?.fullName;
        if (typeof profileName === "string" && profileName.trim().length > 0) {
          authorName = profileName.trim().slice(0, 60);
        }
      } catch (err) {
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          logFirestoreError(err, OperationType.GET, `users/${user.uid}`);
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
      setMyPage(1);
      setTitle("");
      setSummary("");
      setSourceUrl("");
      setOpenForm(false);
      setNotice(isEn ? "Material submitted. It will appear publicly after administrator approval." : "Đã gửi tài liệu! Tài liệu đang ở trạng thái chờ quản trị viên duyệt trước khi hiển thị công khai.");
    } catch (err) {
      setError(isEn ? "Unable to submit the material. Please try again." : "Không thể gửi tài liệu. Vui lòng thử lại.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.CREATE, "materials");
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
      setError(isEn ? "Unable to remove this material." : "Không thể xóa tài liệu này.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.DELETE, `materials/${item.id}`);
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
          normalizeSearchText(`${x.title} ${x.summary} ${x.category} ${x.format ?? ""} ${x.authorName}`).includes(normalizeSearchText(search)),
      ),
    [items, category, search],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / MATERIALS_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = useMemo(
    () => filtered.slice((currentPage - 1) * MATERIALS_PAGE_SIZE, currentPage * MATERIALS_PAGE_SIZE),
    [filtered, currentPage],
  );
  const myTotalPages = Math.max(1, Math.ceil(myItems.length / MY_MATERIALS_PAGE_SIZE));
  const currentMyPage = Math.min(myPage, myTotalPages);
  const pagedMyItems = useMemo(
    () => myItems.slice((currentMyPage - 1) * MY_MATERIALS_PAGE_SIZE, currentMyPage * MY_MATERIALS_PAGE_SIZE),
    [myItems, currentMyPage],
  );

  useEffect(() => {
    const onHashChange = () => {
      const targetPage = getHashTargetPage(filtered, MATERIALS_PAGE_SIZE);
      if (targetPage) setPage(targetPage);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [filtered]);

  useSearchTargetHighlight(pagedItems);

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    scrollToListAnchor(listTopRef.current);
  }

  function handleMyPageChange(nextPage: number) {
    setMyPage(nextPage);
    scrollToListAnchor(myListTopRef.current);
  }

  return (
    <>
      <PageHeading
        eyebrow="STUDY MATERIALS"
        title={isEn ? "Learning materials" : "Tài liệu học tập"}
        description={isEn ? "A community library of textbooks, outlines, slides and revision materials reviewed by STP administrators." : "Kho giáo trình, đề cương, slide và tài liệu ôn tập do cộng đồng đóng góp và đã được quản trị viên duyệt."}
        action={
          <div className="toolbar">
            {isAdmin && (
              <Link href="/admin?tab=materials" className="btn btn-outline">
                {isEn ? "Review materials" : "Duyệt tài liệu"}
              </Link>
            )}
            <button type="button" className="btn btn-primary" aria-expanded={openForm} onClick={() => setOpenForm((v) => !v)}>
              <Plus size={15} aria-hidden="true" />
              {isEn ? "Submit material" : "Đăng tài liệu"}
            </button>
          </div>
        }
      />

      {openForm && (
        <section className="card card-pad" style={{ marginBottom: 18 }}>
          <div className="panel-head">
            <div>
              <h2 className="section-title">{isEn ? "Contribute a new material" : "Đóng góp tài liệu mới"}</h2>
              <p className="section-subtitle">
                {isEn ? "Submissions stay pending and become public only after administrator approval." : "Tài liệu sau khi gửi sẽ ở trạng thái chờ duyệt và chỉ hiển thị công khai sau khi admin xác nhận."}
              </p>
            </div>
            <span className="badge badge-blue">{isEn ? "Approval required" : "Chờ duyệt trước khi đăng"}</span>
          </div>

          <form onSubmit={submitMaterial}>
            <div className="field">
              <label htmlFor="material-title">{isEn ? 'Material title' : 'Tiêu đề tài liệu'}</label>
              <input
                id="material-title"
                required
                minLength={3}
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isEn ? "Example: Data Structures and Algorithms exam collection" : "Ví dụ: Tổng hợp đề thi Cấu trúc dữ liệu & Giải thuật"}
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="material-category">{isEn ? 'Category' : 'Danh mục'}</label>
                <select
                  id="material-category"
                  value={submitCategory}
                  onChange={(e) => setSubmitCategory(e.target.value)}
                >
                  {submissionCategories.map((c) => (
                    <option key={c} value={c}>
                      {isEn ? ({"Giáo trình":"Textbooks","Đề thi & Ôn tập":"Exams & Revision","Slide & Ghi chú":"Slides & Notes","Lập trình":"Programming","Kỹ năng":"Skills","Khác":"Other"}[c] || c) : c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="material-format">{isEn ? 'Format' : 'Định dạng'}</label>
                <select id="material-format" value={format} onChange={(e) => setFormat(e.target.value)}>
                  {formats.map((f) => (
                    <option key={f} value={f}>
                      {isEn ? ({"PDF / Drive":"PDF / Drive","Slide":"Slides","Ghi chú":"Notes","Source code":"Source code","Video / Tham khảo":"Video / References"}[f] || f) : f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="material-url">{isEn ? 'Material link (Google Drive, GitHub, OneDrive...)' : 'Liên kết tài liệu (Google Drive, GitHub, OneDrive...)'}</label>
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
              <label htmlFor="material-summary">{isEn ? 'Description' : 'Mô tả nội dung'}</label>
              <textarea
                id="material-summary"
                rows={4}
                required
                minLength={10}
                maxLength={2000}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder={isEn ? "Describe the course, semester, key topics and usage notes..." : "Mô tả môn học, học kỳ, nội dung chính và lưu ý khi sử dụng tài liệu..."}
              />
            </div>

            <div className="toolbar">
              <button className="btn btn-primary" type="submit" disabled={submitting}>
                <Send size={14} />
                {submitting ? (isEn ? "Submitting..." : "Đang gửi...") : (isEn ? "Submit for review" : "Gửi chờ duyệt")}
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setOpenForm(false)} disabled={submitting}>
                {isEn ? "Cancel" : "Hủy"}
              </button>
            </div>
          </form>
        </section>
      )}

      {error && !(!loading && items.length === 0) && <div className="alert" role="status">{error}</div>}
      {notice && <div className="alert success" role="status">{notice}</div>}

      <div ref={listTopRef} className="card card-pad pagination-anchor" style={{ marginBottom: 18 }}>
        <div className="toolbar" role="search">
          <div className="search-wrap">
            <Search size={16} aria-hidden="true" />
            <input
              className="search-input"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder={isEn ? "Search textbooks, outlines, slides or authors..." : "Tìm giáo trình, đề cương, slide, tác giả..."}
              aria-label={isEn ? "Search learning materials" : "Tìm kiếm tài liệu học tập"}
            />
          </div>
          <SlidersHorizontal size={17} color="var(--muted)" aria-hidden="true" />
        </div>
        <div className="toolbar" style={{ marginTop: 13 }} role="group" aria-label={isEn ? "Material categories" : "Danh mục tài liệu"}>
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => { setCategory(c); setPage(1); }}
              className={`btn ${category === c ? "btn-primary" : "btn-outline"}`}
              style={{ minHeight: 33, padding: "0 12px" }}
            >
              {isEn ? ({"Tất cả":"All","Giáo trình":"Textbooks","Đề thi & Ôn tập":"Exams & Revision","Slide & Ghi chú":"Slides & Notes","Lập trình":"Programming","Kỹ năng":"Skills","Khác":"Other"}[c] || c) : c}
            </button>
          ))}
        </div>
      </div>

      {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading materials" : "Đang tải tài liệu"}/> : error && !items.length ? <ErrorState title={isEn ? "Materials could not be loaded" : "Không thể tải tài liệu"} description={error} retryLabel={isEn ? "Try again" : "Thử lại"} retry={() => void loadPublished()}/> : filtered.length === 0 ? (
        <section className="card">
          <EmptyState icon={BookOpen} title={isEn ? "No approved materials" : "Chưa có tài liệu được duyệt"} description={isEn ? "Use Submit material to contribute a useful resource. It will appear after review." : "Hãy đóng góp tài liệu hữu ích bằng nút Đăng tài liệu. Tài liệu sẽ hiển thị tại đây sau khi quản trị viên duyệt."}/>
        </section>
      ) : (
        <>
          <div className="grid two-col">
            {pagedItems.map((item) => {
              const safeUrl = safeExternalUrl(item.sourceUrl);
              return (
                <article className="card item-card" key={item.id} id={item.id}>
                  <div className="item-meta">
                    <span className="badge badge-blue">{localizeMaterialLabel(item.category, isEn)}</span>
                    <span className="badge badge-green">{isEn ? "Approved" : "Đã duyệt"}</span>
                    <span>·</span>
                    <span>{item.authorName}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.summary}</p>
                  <div className="item-footer">
                    <span>{localizeMaterialLabel(item.format || "Tài liệu tham khảo", isEn)}</span>
                    <span>
                      <CalendarClock size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
                      {formatDate(item.createdAt)}
                    </span>
                  </div>
                  <div className="toolbar" style={{ marginTop: 14 }}>
                    <BookmarkButton itemId={item.id} itemType="material" title={item.title} path="/materials" category={item.category} />
                    {safeUrl && (
                      <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                        {isEn ? "Open material" : "Mở tài liệu"} <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filtered.length}
            pageSize={MATERIALS_PAGE_SIZE}
            onPageChange={handlePageChange}
            isEn={isEn}
            itemLabel={isEn ? "materials" : "tài liệu"}
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMorePublished()}
          />
        </>
      )}

      {user && user.emailVerified && (myItems.length > 0 || loadingMine) && (
        <section ref={myListTopRef} className="card card-pad pagination-anchor" style={{ marginTop: 22 }}>
          <div className="panel-head">
            <div>
              <h2 className="section-title">{isEn ? "Your submissions" : "Tài liệu bạn đã gửi"}</h2>
              <p className="section-subtitle">{isEn ? "Track review status from STP administrators" : "Theo dõi trạng thái xét duyệt từ quản trị viên STP"}</p>
            </div>
            <span className="badge">{myItems.length} {isEn ? "materials" : "tài liệu"}</span>
          </div>

          {loadingMine ? (
            <LoadingSkeleton rows={3} label={isEn ? "Loading your submissions" : "Đang tải tài liệu đã gửi"}/>
          ) : (
            <>
              <div className="list">
                {pagedMyItems.map((item) => {
                  const badge = statusBadge(item.status, isEn);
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
                          {item.format ? ` · ${item.format}` : ""} · {isEn ? "Submitted" : "Gửi ngày"} {formatDate(item.createdAt)}
                        </p>
                        {item.reviewNote && (
                          <p style={{ color: "var(--red)", marginTop: 4 }}>{isEn ? "Review note:" : "Ghi chú duyệt:"} {item.reviewNote}</p>
                        )}
                        <div className="toolbar" style={{ marginTop: 8 }}>
                          {safeUrl && (
                            <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                              {isEn ? "View link" : "Xem liên kết"} <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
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
                              {deletingId === item.id ? (isEn ? "Removing..." : "Đang xóa...") : (isEn ? "Withdraw" : "Rút lại")}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <Pagination
                currentPage={currentMyPage}
                totalPages={myTotalPages}
                totalItems={myItems.length}
                pageSize={MY_MATERIALS_PAGE_SIZE}
                onPageChange={handleMyPageChange}
                isEn={isEn}
                itemLabel={isEn ? "submissions" : "tài liệu"}
              />
            </>
          )}
        </section>
      )}

      <div className="notice" style={{ marginTop: 18 }}>
        {isEn ? "All member-contributed materials are reviewed before becoming public. Share legitimate learning resources that do not contain malware." : "Mọi tài liệu do thành viên đóng góp đều phải chờ quản trị viên kiểm duyệt trước khi hiển thị công khai. Vui lòng chia sẻ nguồn học liệu hợp lệ và không chứa mã độc."}
      </div>
    </>
  );
}
