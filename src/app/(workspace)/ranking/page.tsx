"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query, startAfter, where, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { Award, Medal, Trophy } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { PremiumTick } from "@/components/ui/rank-badge";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { computeContributionRanking, type RankingRow } from "@/lib/ranking-core.mjs";

type Contribution = { authorId?: string; authorName?: string };

export default function RankingPage() {
  const { locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [rows, setRows] = useState<RankingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    await Promise.resolve();
    const en = isEnRef.current;
    setLoading(true);
    setError("");
    try {
      const serverResponse = await fetch("/api/ranking").catch(() => null);
      if (serverResponse?.ok) {
        const payload = (await serverResponse.json().catch(() => null)) as {
          rows?: RankingRow[];
          source?: string;
        } | null;
        if (payload?.source === "admin" && Array.isArray(payload.rows)) {
          setRows(payload.rows);
          return;
        }
      }

      if (!db) throw new Error(en ? "Firebase is not configured." : "Firebase chưa được cấu hình.");
      const database = db;
      try {
        const statsSnap = await getDocs(query(collection(database, "contributionStats"), orderBy("score", "desc"), limit(50)));
        if (!statsSnap.empty) {
          const statRows: RankingRow[] = statsSnap.docs
            .map((item) => {
              const data = item.data();
              return {
                uid: item.id,
                name: typeof data.name === "string" && data.name.trim() ? data.name.trim() : "Thành viên",
                memberId: typeof data.memberId === "string" && /^\d{6}$/.test(data.memberId) ? data.memberId : null,
                rank: data.rank === "premium" ? "premium" : "free",
                posts: Math.max(0, Math.floor(Number(data.posts || 0))),
                materials: Math.max(0, Math.floor(Number(data.materials || 0))),
                score: Math.max(0, Math.floor(Number(data.score || 0))),
              } satisfies RankingRow;
            })
            .filter((row) => row.score > 0 || row.posts > 0 || row.materials > 0);
          if (statRows.length > 0) {
            setRows(statRows);
            return;
          }
        }
      } catch {
        // Fall back to paginated collection scan if contributionStats is unavailable.
      }

      const fetchPublished = async (name: string) => {
        const items: Contribution[] = [];
        let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
        while (items.length < 1000) {
          let snap;
          try {
            snap = await getDocs(
              cursor
                ? query(collection(database, name), where("status", "==", "published"), orderBy("createdAt", "desc"), startAfter(cursor), limit(250))
                : query(collection(database, name), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(250)),
            );
          } catch {
            snap = await getDocs(query(collection(database, name), where("status", "==", "published"), limit(250)));
            for (const item of snap.docs) items.push(item.data() as Contribution);
            break;
          }
          if (snap.empty) break;
          for (const item of snap.docs) items.push(item.data() as Contribution);
          cursor = snap.docs[snap.docs.length - 1];
          if (snap.size < 250) break;
        }
        return items;
      };
      const [posts, materials] = await Promise.all([fetchPublished("forumPosts"), fetchPublished("materials")]);
      setRows(computeContributionRanking(posts, materials, {}, 50));
    } catch {
      setError(isEnRef.current ? "Unable to load the community ranking." : "Không thể tải bảng xếp hạng cộng đồng.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { Promise.resolve().then(() => { void load(); }); }, [load]);

  return <>
    <PageHeading eyebrow="STP COMMUNITY" title={isEn ? "Contribution ranking" : "Xếp hạng đóng góp"} description={isEn ? "A community contribution score based on published forum posts and approved materials. It is not an official TDTU training-points result." : "Điểm đóng góp cộng đồng dựa trên bài Forum đã đăng và tài liệu đã được duyệt. Đây không phải kết quả điểm rèn luyện chính thức của TDTU."} />
    <section className="card card-pad">
      <div className="item-meta"><span className="badge badge-blue">{isEn ? "Scoring" : "Cách tính"}</span><span>{isEn ? "Published post: 2 points (maximum 20); approved material: 10 points." : "Bài Forum đã đăng: 2 điểm (tối đa 20); tài liệu đã duyệt: 10 điểm."}</span></div>
      {loading ? <LoadingSkeleton rows={6} label={isEn ? "Loading community ranking" : "Đang tải xếp hạng cộng đồng"}/> : error ? <ErrorState title={isEn ? "Ranking could not be loaded" : "Không thể tải xếp hạng"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : rows.length === 0 ? <EmptyState icon={Trophy} title={isEn ? "No contributions yet" : "Chưa có đóng góp"} description={isEn ? "Published contributions will appear here." : "Các đóng góp đã xuất bản sẽ xuất hiện tại đây."} /> : <div className="ranking-list">{rows.map((row, index) => <div className="ranking-row" key={row.uid}><div className="ranking-position">{index === 0 ? <Trophy size={19}/> : index < 3 ? <Medal size={18}/> : <span>{index + 1}</span>}</div><div className="ranking-member">{row.memberId ? <Link href={`/profile/${row.memberId}`} className="inline-author-name ranking-profile-link"><strong>{row.name}</strong>{row.rank === "premium" && <PremiumTick isEn={isEn} size={14} />}</Link> : <strong className="inline-author-name">{row.name}{row.rank === "premium" && <PremiumTick isEn={isEn} size={14} />}</strong>}<span>{row.posts} {isEn ? "posts" : "bài viết"} · {row.materials} {isEn ? "materials" : "tài liệu"}</span></div><div className="ranking-score"><Award size={15}/>{row.score}</div></div>)}</div>}
    </section>
  </>;
}
