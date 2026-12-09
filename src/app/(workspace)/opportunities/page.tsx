"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { ArrowUpRight, BriefcaseBusiness, CalendarClock, Search, SlidersHorizontal } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate } from "@/lib/utils";

type Opportunity = { id: string; title: string; summary: string; category: string; reward?: string; deadline?: unknown; sourceUrl?: string; verified?: boolean; status?: string };
const categories = ["Tất cả", "Freelance", "Part-time", "Cuộc thi", "Bounty", "Học bổng", "Thực tập"];

export default function OpportunitiesPage() {
  const [items, setItems] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Tất cả");

  useEffect(() => {
    async function load() {
      if (!db) {
        setLoading(false);
        return;
      }
      try {
        const snap = await getDocs(
          query(collection(db, "opportunities"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(50)),
        );
        setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Opportunity)));
      } catch (err) {
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.LIST, "opportunities");
        }
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  const filtered = useMemo(() => items.filter((x) => (category === "Tất cả" || x.category === category) && `${x.title} ${x.summary} ${x.category}`.toLowerCase().includes(search.toLowerCase())), [items, category, search]);
  return <>
    <PageHeading eyebrow="STUDENT OPPORTUNITIES" title="Kiếm tiền & cơ hội" description="Khám phá việc làm, cuộc thi có thưởng, bounty, học bổng và chương trình thực tập." />
    <div className="card card-pad" style={{ marginBottom: 18 }}><div className="toolbar"><div className="search-wrap"><Search size={16} /><input className="search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm công việc, cuộc thi, học bổng..." /></div><SlidersHorizontal size={17} color="var(--muted)" /></div><div className="toolbar" style={{ marginTop: 13 }}>{categories.map((c) => <button key={c} onClick={() => setCategory(c)} className={`btn ${category === c ? "btn-primary" : "btn-outline"}`} style={{ minHeight: 33, padding: "0 12px" }}>{c}</button>)}</div></div>
    {loading ? <div className="card card-pad">Đang tải cơ hội...</div> : filtered.length === 0 ? <section className="card"><EmptyState icon={BriefcaseBusiness} title="Chưa có cơ hội được đăng" description="Ban quản trị STP sẽ cập nhật cơ hội đã kiểm tra nguồn và hạn đăng ký tại đây." /></section> : <div className="grid two-col">{filtered.map((item) => <article className="card item-card" key={item.id}><div className="item-meta"><span className="badge badge-blue">{item.category}</span>{item.verified && <span className="badge badge-green">Đã xác minh nguồn</span>}</div><h3>{item.title}</h3><p>{item.summary}</p><div className="item-footer"><span>{item.reward || "Xem chi tiết"}</span><span><CalendarClock size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />Hạn: {formatDate(item.deadline)}</span></div>{item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="text-link" style={{ display: "inline-block", marginTop: 14 }}>Nguồn chính thức <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} /></a>}</article>)}</div>}
    <div className="notice" style={{ marginTop: 18 }}>STP chỉ tổng hợp cơ hội và dẫn tới nguồn chính thức. Hãy kiểm tra kỹ đơn vị tổ chức, điều khoản và không chuyển tiền/OTP cho bên tuyển dụng không đáng tin cậy.</div>
  </>;
}
