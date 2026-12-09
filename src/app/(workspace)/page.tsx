"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { collection, doc, getCountFromServer, getDoc, query, where } from "firebase/firestore";
import { ArrowRight, ArrowUpRight, Award, BookOpen, BriefcaseBusiness, CalendarDays, ChartNoAxesCombined, CircleDollarSign, GraduationCap, MessagesSquare, Newspaper, Sparkles, Users, Wrench } from "lucide-react";
import { motion } from "motion/react";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { PersonalizedRecommendations } from "@/components/recommendations/personalized-recommendations";

const quick = [
  { href: "/drl", title: "Theo dõi điểm rèn luyện", desc: "Xem tiến độ và lịch sử DRL của bạn.", icon: ChartNoAxesCombined, color: "blue" },
  { href: "/forum", title: "Chia sẻ cùng cộng đồng", desc: "Đặt câu hỏi và trao đổi kiến thức.", icon: MessagesSquare, color: "red" },
  { href: "/opportunities", title: "Khám phá cơ hội", desc: "Cuộc thi, học bổng và việc làm.", icon: BriefcaseBusiness, color: "blue" },
  { href: "/tools", title: "Tool hỗ trợ sinh viên", desc: "Công cụ học tập, lập trình và AI hữu ích.", icon: Wrench, color: "blue" },
  { href: "/materials", title: "Kho tài liệu học tập", desc: "Giáo trình, đề cương và ghi chú đã kiểm duyệt.", icon: BookOpen, color: "blue" }
];
const latest = [
  { icon: BookOpen, title: "Bắt đầu hành trình cùng STP", text: "Hoàn thiện hồ sơ và khám phá các khu vực của cộng đồng.", tag: "Hướng dẫn" },
  { icon: Award, title: "Chia sẻ kiến thức, tạo giá trị", text: "Những đóng góp hữu ích giúp cộng đồng phát triển.", tag: "Cộng đồng" },
  { icon: CalendarDays, title: "Theo dõi các cơ hội mới", text: "Lưu lại cuộc thi và chương trình phù hợp với bạn.", tag: "Cơ hội" }
];

export default function HomePage() {
  const { user, t } = useApp();
  const [stats, setStats] = useState<{ members: number | null; posts: number | null; news: number | null; opportunities: number | null }>({
    members: null,
    posts: null,
    news: null,
    opportunities: null,
  });

  useEffect(() => {
    let alive = true;
    async function loadStats() {
      try {
        const response = await fetch("/api/public-stats");
        if (response.ok) {
          const data = (await response.json()) as {
            members: number | null;
            posts: number | null;
            news: number | null;
            opportunities: number | null;
            source?: string;
          };
          if (data.source === "admin" && alive) {
            setStats({
              members: data.members,
              posts: data.posts,
              news: data.news,
              opportunities: data.opportunities,
            });
            return;
          }
        }
      } catch {
        // Fallback to client Firestore aggregate counts below.
      }

      if (!db) return;
      try {
        const [postsSnap, newsSnap, oppsSnap, counterSnap] = await Promise.all([
          getCountFromServer(query(collection(db, "forumPosts"), where("status", "==", "published"))),
          getCountFromServer(query(collection(db, "news"), where("status", "==", "published"))),
          getCountFromServer(query(collection(db, "opportunities"), where("status", "==", "published"))),
          user?.emailVerified ? getDoc(doc(db, "counters", "memberId")) : Promise.resolve(null),
        ]);
        if (alive) {
          const membersCount =
            counterSnap && counterSnap.exists() && typeof counterSnap.data()?.current === "number"
              ? counterSnap.data()!.current
              : null;
          setStats({
            members: membersCount,
            posts: postsSnap.data().count,
            news: newsSnap.data().count,
            opportunities: oppsSnap.data().count,
          });
        }
      } catch (error) {
        if (error instanceof Error && /permission|insufficient/i.test(error.message)) {
          handleFirestoreError(error, OperationType.LIST, "forumPosts");
        }
      }
    }
    void loadStats();
    return () => { alive = false; };
  }, [user?.emailVerified]);

  return <>
    <section className="hero"><div className="hero-content"><div className="hero-kicker">Student community · Learn · Connect · Grow</div><h1>{t("welcome")}<br/><span style={{color:"#ffd8d8"}}>Share. Train. Progress.</span></h1><p>{t("tagline")} STP kết nối hoạt động sinh viên, điểm rèn luyện, kiến thức và cơ hội phát triển trong một không gian chung.</p><div className="hero-actions"><Link href={user ? "/drl" : "/register"} className="btn btn-white">{user ? "Mở bảng điều khiển" : "Tham gia STP"}<ArrowRight size={15}/></Link><Link href="/about" className="btn" style={{color:"white",borderColor:"rgba(255,255,255,.35)",background:"rgba(255,255,255,.08)"}}>Tìm hiểu thêm</Link></div></div><div className="hero-orb"/></section>
    <div className="grid stats-grid">
      {[{label:"Thành viên",value:stats.members===null?"—":stats.members.toLocaleString("vi-VN"),icon:Users,foot:"Tài khoản đã xác minh"},{label:"Bài viết cộng đồng",value:stats.posts===null?"—":stats.posts.toLocaleString("vi-VN"),icon:MessagesSquare,foot:"Bài viết đang hiển thị"},{label:"Tin tức STP",value:stats.news===null?"—":stats.news.toLocaleString("vi-VN"),icon:Newspaper,foot:"Tin đã xuất bản"},{label:"Cơ hội đang mở",value:stats.opportunities===null?"—":stats.opportunities.toLocaleString("vi-VN"),icon:CircleDollarSign,foot:"Cơ hội đã xuất bản"}].map((item,i)=>{const Icon=item.icon;return <motion.div key={item.label} className="card stat-card" initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} transition={{delay:i*.06}}><div className="stat-top"><span>{item.label}</span><span className="stat-icon"><Icon size={17}/></span></div><div className="stat-value">{item.value}</div><div className="stat-foot">{item.foot}</div></motion.div>})}
    </div>
    <div className="grid two-col" style={{marginTop:23}}>
      <section className="card card-pad"><div className="panel-head"><div><h2 className="section-title">Bắt đầu với STP</h2><p className="section-subtitle">Những khu vực quan trọng dành cho bạn</p></div><Sparkles size={19} color="var(--blue)"/></div><div className="grid">{quick.map(item=>{const Icon=item.icon;return <motion.div key={item.href} whileHover={{y:-3}}><Link href={item.href} className="list-row"><div className="list-icon"><Icon size={19}/></div><div className="list-main"><strong>{item.title}</strong><p>{item.desc}</p></div><ArrowUpRight size={17} color="var(--muted)"/></Link></motion.div>})}</div></section>
      <section className="card card-pad"><div className="panel-head"><div><h2 className="section-title">Thông tin nổi bật</h2><p className="section-subtitle">Không gian dành cho cộng đồng STP</p></div><span className="badge badge-blue">STP</span></div><div className="list">{latest.map(item=>{const Icon=item.icon;return <div className="list-row" key={item.title}><div className="list-icon"><Icon size={18}/></div><div className="list-main"><strong>{item.title}</strong><p>{item.text}</p><div style={{marginTop:7}}><span className="badge">{item.tag}</span></div></div></div>})}</div></section>
    </div>
    <PersonalizedRecommendations />
    <section className="card card-pad" style={{marginTop:19}}><div className="panel-head"><div><h2 className="section-title">Một cộng đồng, nhiều cách phát triển</h2><p className="section-subtitle">STP kết nối các công cụ học tập và phát triển cá nhân</p></div></div><div className="grid three-col">{[{title:"Training Points",desc:"Theo dõi điểm rèn luyện và nhìn lại tiến độ từng học kỳ.",icon:GraduationCap,href:"/drl"},{title:"Knowledge Sharing",desc:"Học hỏi, thảo luận và lưu giữ kiến thức hữu ích.",icon:BookOpen,href:"/forum"},{title:"Opportunities",desc:"Tìm kiếm cuộc thi, học bổng và cơ hội nghề nghiệp.",icon:BriefcaseBusiness,href:"/opportunities"}].map(item=>{const Icon=item.icon;return <Link href={item.href} key={item.title} className="item-card"><div className="list-icon"><Icon size={20}/></div><h3>{item.title}</h3><p>{item.desc}</p><div className="item-footer"><span>Khám phá</span><ArrowRight size={14}/></div></Link>})}</div></section>
  </>;
}
