"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { collection, doc, getCountFromServer, getDoc, query, where } from "firebase/firestore";
import { ArrowRight, ArrowUpRight, Award, BookOpen, BriefcaseBusiness, CalendarDays, ChartNoAxesCombined, CircleDollarSign, GraduationCap, MessagesSquare, Newspaper, Sparkles, Users, Wrench } from "lucide-react";
import { motion } from "motion/react";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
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

export default function HomeClient() {
  const { user, t, locale, preferences } = useApp();
  const isEn = locale === "en";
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
          getCountFromServer(query(collection(db, "forumPosts"), where("status", "==", "published"))).catch((error) => {
            if (error instanceof Error && /permission|insufficient/i.test(error.message)) {
              logFirestoreError(error, OperationType.LIST, "forumPosts");
            }
            return null;
          }),
          getCountFromServer(query(collection(db, "news"), where("status", "==", "published"))).catch(() => null),
          getCountFromServer(query(collection(db, "opportunities"), where("status", "==", "published"))).catch(() => null),
          getDoc(doc(db, "counters", "memberId")).catch(() => null),
        ]);
        if (alive) {
          const membersCount =
            counterSnap && counterSnap.exists() && typeof counterSnap.data()?.current === "number"
              ? counterSnap.data()!.current
              : null;
          setStats({
            members: membersCount,
            posts: postsSnap ? postsSnap.data().count : null,
            news: newsSnap ? newsSnap.data().count : null,
            opportunities: oppsSnap ? oppsSnap.data().count : null,
          });
        }
      } catch (error) {
        if (error instanceof Error && /permission|insufficient/i.test(error.message)) {
          logFirestoreError(error, OperationType.LIST, "forumPosts");
        }
      }
    }
    void loadStats();
    return () => { alive = false; };
  }, [user?.uid]);

  return <>
    <section className="hero"><div className="hero-content"><div className="hero-kicker">Student community · Learn · Connect · Grow</div><h1>{t("welcome")}<br/><span style={{color:"#ffd8d8"}}>Share. Train. Progress.</span></h1><p>{t("tagline")} {isEn ? "STP brings student activities, training points, knowledge and growth opportunities together in one place." : "STP kết nối hoạt động sinh viên, điểm rèn luyện, kiến thức và cơ hội phát triển trong một không gian chung."}</p><div className="hero-actions"><Link href={user ? "/drl" : "/register"} className="btn btn-white">{user ? (isEn ? "Open dashboard" : "Mở bảng điều khiển") : (isEn ? "Join STP" : "Tham gia STP")}<ArrowRight size={15} aria-hidden="true"/></Link><Link href="/about" className="btn" style={{color:"white",borderColor:"rgba(255,255,255,.35)",background:"rgba(255,255,255,.08)"}}>{isEn ? "Learn more" : "Tìm hiểu thêm"}</Link></div></div><div className="hero-orb" aria-hidden="true"/></section>
    <div className="grid stats-grid">
      {[{label:isEn?"Members":"Thành viên",value:stats.members===null?"—":stats.members.toLocaleString(locale==="en"?"en-US":"vi-VN"),icon:Users,foot:isEn?"Verified accounts":"Tài khoản đã xác minh"},{label:isEn?"Community posts":"Bài viết cộng đồng",value:stats.posts===null?"—":stats.posts.toLocaleString(locale==="en"?"en-US":"vi-VN"),icon:MessagesSquare,foot:isEn?"Published posts":"Bài viết đang hiển thị"},{label:isEn?"STP news":"Tin tức STP",value:stats.news===null?"—":stats.news.toLocaleString(locale==="en"?"en-US":"vi-VN"),icon:Newspaper,foot:isEn?"Published articles":"Tin đã xuất bản"},{label:isEn?"Open opportunities":"Cơ hội đang mở",value:stats.opportunities===null?"—":stats.opportunities.toLocaleString(locale==="en"?"en-US":"vi-VN"),icon:CircleDollarSign,foot:isEn?"Published listings":"Cơ hội đã xuất bản"}].map((item,i)=>{const Icon=item.icon;return <motion.div key={item.label} className="card stat-card" initial={preferences.reducedMotion?false:{opacity:0,y:12}} animate={{opacity:1,y:0}} transition={{duration:preferences.reducedMotion?0:0.25,delay:preferences.reducedMotion?0:i*.05}}><div className="stat-top"><span>{item.label}</span><span className="stat-icon" aria-hidden="true"><Icon size={17}/></span></div><div className="stat-value">{item.value}</div><div className="stat-foot">{item.foot}</div></motion.div>})}
    </div>
    <div className="grid two-col" style={{marginTop:23}}>
      <section className="card card-pad"><div className="panel-head"><div><h2 className="section-title">{isEn ? "Get started with STP" : "Bắt đầu với STP"}</h2><p className="section-subtitle">{isEn ? "Explore the main areas of the community" : "Những khu vực quan trọng dành cho bạn"}</p></div><Sparkles size={19} color="var(--blue-ink)" aria-hidden="true"/></div><div className="list">{quick.map((item,index)=>{const Icon=item.icon;const title=isEn?["Track training points","Share with the community","Explore opportunities","Student tools","Learning materials"][index]:item.title;const desc=isEn?["Review your progress and training-point history.","Ask questions and exchange knowledge.","Competitions, scholarships and jobs.","Useful learning, coding and AI tools.","Reviewed textbooks, outlines and notes."][index]:item.desc;return <motion.div key={item.href} whileHover={preferences.reducedMotion?undefined:{y:-3}}><Link href={item.href} className="list-row"><div className="list-icon" aria-hidden="true"><Icon size={19}/></div><div className="list-main"><strong>{title}</strong><p>{desc}</p></div><ArrowUpRight size={17} color="var(--muted)" aria-hidden="true"/></Link></motion.div>})}</div></section>
      <section className="card card-pad"><div className="panel-head"><div><h2 className="section-title">{isEn ? "Community highlights" : "Thông tin nổi bật"}</h2><p className="section-subtitle">{isEn ? "A space for the STP community" : "Không gian dành cho cộng đồng STP"}</p></div><span className="badge badge-blue">STP</span></div><div className="list">{latest.map((item,index)=>{const Icon=item.icon;const title=isEn?["Start your journey with STP","Share knowledge, create value","Keep track of new opportunities"][index]:item.title;const text=isEn?["Complete your profile and explore the community.","Useful contributions help the community grow.","Save competitions and programs that fit you."][index]:item.text;const tag=isEn?["Guide","Community","Opportunities"][index]:item.tag;return <div className="list-row" key={item.title}><div className="list-icon" aria-hidden="true"><Icon size={18}/></div><div className="list-main"><strong>{title}</strong><p>{text}</p><div style={{marginTop:7}}><span className="badge">{tag}</span></div></div></div>})}</div></section>
    </div>
    <PersonalizedRecommendations />
    <section className="card card-pad" style={{marginTop:19}}><div className="panel-head"><div><h2 className="section-title">{isEn ? "One community, many ways to grow" : "Một cộng đồng, nhiều cách phát triển"}</h2><p className="section-subtitle">{isEn ? "STP connects tools for learning and personal growth" : "STP kết nối các công cụ học tập và phát triển cá nhân"}</p></div></div><div className="grid three-col">{[{title:isEn?"Training Points":"Điểm rèn luyện",desc:isEn?"Track your training points across semesters.":"Theo dõi điểm rèn luyện và nhìn lại tiến độ từng học kỳ.",icon:GraduationCap,href:"/drl"},{title:isEn?"Knowledge Sharing":"Chia sẻ kiến thức",desc:isEn?"Learn, discuss and save useful knowledge.":"Học hỏi, thảo luận và lưu giữ kiến thức hữu ích.",icon:BookOpen,href:"/forum"},{title:isEn?"Opportunities":"Cơ hội",desc:isEn?"Find competitions, scholarships and career paths.":"Tìm kiếm cuộc thi, học bổng và cơ hội nghề nghiệp.",icon:BriefcaseBusiness,href:"/opportunities"}].map(item=>{const Icon=item.icon;return <Link href={item.href} key={item.title} className="item-card"><div className="list-icon" aria-hidden="true"><Icon size={20}/></div><h3>{item.title}</h3><p>{item.desc}</p><div className="item-footer"><span>{isEn ? "Explore" : "Khám phá"}</span><ArrowRight size={14} aria-hidden="true"/></div></Link>})}</div></section>
  </>;
}
