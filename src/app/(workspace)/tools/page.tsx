"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { ArrowUpRight, CalendarClock, Search, SlidersHorizontal, Wrench } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate, safeExternalUrl } from "@/lib/utils";

type ToolItem = {
  id: string;
  title: string;
  summary: string;
  category: string;
  pricing?: string;
  sourceUrl?: string;
  verified?: boolean;
  status?: string;
  createdAt?: unknown;
};

const categories = ["Tất cả", "Học tập", "Lập trình", "AI & Tự động hóa", "Thiết kế", "Tiện ích"];

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export default function ToolsPage() {
  const { userRole } = useApp();
  const [items, setItems] = useState<ToolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Tất cả");
  const [error, setError] = useState("");

  const isAdmin = userRole === "admin" || userRole === "super_admin";

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) setSearch(initialQuery);
  }, []);

  useEffect(() => {
    async function load() {
      if (!db) {
        setLoading(false);
        return;
      }
      try {
        try {
          const snap = await getDocs(
            query(collection(db, "tools"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(50)),
          );
          setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ToolItem)));
        } catch (indexErr) {
          const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
          if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
            const fallbackSnap = await getDocs(
              query(collection(db, "tools"), where("status", "==", "published"), limit(50)),
            );
            const sorted = fallbackSnap.docs
              .map((d) => ({ id: d.id, ...d.data() } as ToolItem))
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setItems(sorted);
          } else {
            throw indexErr;
          }
        }
      } catch (err) {
        setError("Không thể tải danh sách công cụ từ Firestore.");
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.LIST, "tools");
        }
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  const filtered = useMemo(
    () =>
      items.filter(
        (x) =>
          (category === "Tất cả" || x.category === category) &&
          `${x.title} ${x.summary} ${x.category} ${x.pricing ?? ""}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [items, category, search],
  );

  return (
    <>
      <PageHeading
        eyebrow="STUDENT TOOLKIT"
        title="Tool hỗ trợ sinh viên"
        description="Tổng hợp công cụ học tập, lập trình, thiết kế, AI và tiện ích hữu ích đã được chọn lọc cho sinh viên."
        action={
          isAdmin ? (
            <Link href="/admin?tab=tools" className="btn btn-primary">
              Quản lý Tool
            </Link>
          ) : undefined
        }
      />
      {error && <div className="alert">{error}</div>}
      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="toolbar">
          <div className="search-wrap">
            <Search size={16} />
            <input
              className="search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm công cụ học tập, lập trình, AI..."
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
        <div className="card card-pad">Đang tải danh sách công cụ...</div>
      ) : filtered.length === 0 ? (
        <section className="card">
          <EmptyState
            icon={Wrench}
            title="Chưa có tool phù hợp"
            description="Ban quản trị STP sẽ cập nhật các công cụ học tập và tiện ích đã kiểm tra nguồn tại đây."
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
                  {item.verified && <span className="badge badge-green">Đã xác minh nguồn</span>}
                </div>
                <h3>{item.title}</h3>
                <p>{item.summary}</p>
                <div className="item-footer">
                  <span>{item.pricing || "Xem chi tiết"}</span>
                  <span>
                    <CalendarClock size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
                    {formatDate(item.createdAt)}
                  </span>
                </div>
                <div className="toolbar" style={{ marginTop: 14 }}>
                <BookmarkButton itemId={item.id} itemType="tool" title={item.title} path="/tools" category={item.category} />
                {safeUrl && (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link"
                    style={{ display: "inline-block", marginTop: 14 }}
                  >
                    Truy cập công cụ <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} />
                  </a>
                )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="notice" style={{ marginTop: 18 }}>
        STP chỉ tổng hợp công cụ và dẫn tới trang chính thức. Hãy kiểm tra kỹ quyền truy cập và bảo mật tài khoản trước khi kết nối ứng dụng bên thứ ba.
      </div>
    </>
  );
}
