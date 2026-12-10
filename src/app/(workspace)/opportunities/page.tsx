"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { ArrowUpRight, BriefcaseBusiness, CalendarClock, Search, SlidersHorizontal } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { useApp } from "@/components/providers/app-provider";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { includeSearchTarget, useSearchTargetHighlight } from "@/lib/search-target";

type Opportunity = { id: string; title: string; summary: string; category: string; reward?: string; deadline?: unknown; sourceUrl?: string; verified?: boolean; status?: string; createdAt?: unknown };
const categories = [
  { value: "all", vi: "Tất cả", en: "All" }, { value: "Freelance", vi: "Freelance", en: "Freelance" },
  { value: "Part-time", vi: "Part-time", en: "Part-time" }, { value: "Cuộc thi", vi: "Cuộc thi", en: "Competitions" },
  { value: "Bounty", vi: "Bounty", en: "Bounties" }, { value: "Học bổng", vi: "Học bổng", en: "Scholarships" },
  { value: "Thực tập", vi: "Thực tập", en: "Internships" },
];
function toMillis(value: unknown): number {
  if (!value || typeof value !== "object" || !("toMillis" in value) || typeof (value as { toMillis?: unknown }).toMillis !== "function") return 0;
  return (value as { toMillis: () => number }).toMillis();
}

export default function OpportunitiesPage() {
  const { locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [items, setItems] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [error, setError] = useState("");

  useEffect(() => { const initial = new URLSearchParams(window.location.search).get("q"); if (initial) Promise.resolve().then(() => setSearch(initial)); }, []);

  const load = useCallback(async () => {
    await Promise.resolve();
    const en = isEnRef.current;
    if (!db) { setLoading(false); setError(en ? "Firebase is not configured." : "Firebase chưa được cấu hình."); return; }
    setLoading(true); setError("");
    try {
      let rows: Opportunity[];
      try {
        const snapshot = await getDocs(query(collection(db, "opportunities"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(40)));
        rows = snapshot.docs.map(document => ({ id: document.id, ...document.data() } as Opportunity));
      } catch (indexErr) {
        const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
        if (code !== "failed-precondition" && !(indexErr instanceof Error && /index/i.test(indexErr.message))) throw indexErr;
        const fallback = await getDocs(query(collection(db, "opportunities"), where("status", "==", "published"), limit(40)));
        rows = fallback.docs.map(document => ({ id: document.id, ...document.data() } as Opportunity)).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      }
      try { rows = await includeSearchTarget(db, "opportunities", rows); } catch { /* Keep the published list available if a selected search result cannot be loaded. */ }
      setItems(rows);
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load opportunities. Check your connection and retry." : "Không thể tải cơ hội. Hãy kiểm tra kết nối và thử lại.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "opportunities");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { Promise.resolve().then(() => { void load(); }); }, [load]);

  useSearchTargetHighlight(items);
  const filtered = useMemo(() => {
    const needle = normalizeSearchText(search);
    return items.filter(item => (category === "all" || item.category === category) && normalizeSearchText(`${item.title} ${item.summary} ${item.category}`).includes(needle));
  }, [items, category, search]);
  return <>
    <PageHeading eyebrow="STUDENT OPPORTUNITIES" title={isEn ? "Opportunities & earning" : "Kiếm tiền & cơ hội"} description={isEn ? "Explore jobs, prize competitions, bounties, scholarships and internships." : "Khám phá việc làm, cuộc thi có thưởng, bounty, học bổng và chương trình thực tập."}/>
    <div className="card card-pad" style={{marginBottom:18}}><div className="toolbar" role="search"><div className="search-wrap"><Search size={16}/><input className="search-input" value={search} onChange={event => setSearch(event.target.value)} placeholder={isEn ? "Search jobs, competitions, scholarships..." : "Tìm công việc, cuộc thi, học bổng..."} aria-label={isEn ? "Search opportunities" : "Tìm kiếm cơ hội"}/></div><SlidersHorizontal size={17} color="var(--muted)" aria-hidden="true"/></div><div className="toolbar" style={{marginTop:13}} aria-label={isEn ? "Opportunity categories" : "Danh mục cơ hội"}>{categories.map(item => <button key={item.value} type="button" aria-pressed={category === item.value} onClick={() => setCategory(item.value)} className={`btn ${category === item.value ? "btn-primary" : "btn-outline"}`} style={{minHeight:33,padding:"0 12px"}}>{isEn ? item.en : item.vi}</button>)}</div></div>
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading opportunities" : "Đang tải cơ hội"}/> : error ? <ErrorState title={isEn ? "Opportunities could not be loaded" : "Không thể tải cơ hội"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : filtered.length === 0 ? <section className="card"><EmptyState icon={BriefcaseBusiness} title={isEn ? "No opportunities found" : "Chưa có cơ hội được đăng"} description={isEn ? "Verified opportunities published by STP editors will appear here." : "Ban quản trị STP sẽ cập nhật cơ hội đã kiểm tra nguồn và hạn đăng ký tại đây."}/></section> : <div className="grid two-col">{filtered.map(item => { const safeUrl = safeExternalUrl(item.sourceUrl); return <article className="card item-card" key={item.id} id={item.id}><div className="item-meta"><span className="badge badge-blue">{item.category}</span>{item.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}</div><h3>{item.title}</h3><p>{item.summary}</p><div className="item-footer"><span>{item.reward || (isEn ? "View details" : "Xem chi tiết")}</span><span><CalendarClock size={13} style={{verticalAlign:"middle",marginRight:5}}/>{isEn ? "Deadline:" : "Hạn:"} {formatDate(item.deadline)}</span></div><div className="toolbar" style={{marginTop:14}}><BookmarkButton itemId={item.id} itemType="opportunity" title={item.title} path="/opportunities" category={item.category}/>{safeUrl && <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link" style={{display:"inline-block",marginTop:14}}>{isEn ? "Official source" : "Nguồn chính thức"} <ArrowUpRight size={13} style={{verticalAlign:"middle"}}/></a>}</div></article>; })}</div>}
    <div className="notice" style={{marginTop:18}}>{isEn ? "STP only aggregates opportunities and links to official sources. Verify organizers and terms carefully. Never send money or OTP codes to untrusted recruiters." : "STP chỉ tổng hợp cơ hội và dẫn tới nguồn chính thức. Hãy kiểm tra kỹ đơn vị tổ chức, điều khoản và không chuyển tiền/OTP cho bên tuyển dụng không đáng tin cậy."}</div>
  </>;
}
