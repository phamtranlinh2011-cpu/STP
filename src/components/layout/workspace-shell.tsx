"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Bell, BriefcaseBusiness, ChartNoAxesCombined, ChevronRight, House, MessagesSquare, Moon, Newspaper, Settings, ShieldCheck, Sun, UserRound, Languages } from "lucide-react";
import { Brand } from "@/components/brand";
import { useApp } from "@/components/providers/app-provider";
import { initials } from "@/lib/utils";
import { motion } from "motion/react";

const nav = [
  { href: "/", key: "home" as const, icon: House },
  { href: "/drl", key: "drl" as const, icon: ChartNoAxesCombined },
  { href: "/forum", key: "forum" as const, icon: MessagesSquare },
  { href: "/news", key: "news" as const, icon: Newspaper },
  { href: "/opportunities", key: "opportunities" as const, icon: BriefcaseBusiness }
];
const secondary = [
  { href: "/profile", key: "profile" as const, icon: UserRound },
  { href: "/notifications", key: "notifications" as const, icon: Bell },
  { href: "/settings", key: "settings" as const, icon: Settings }
];

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, userRole, mustChangePassword, theme, locale, setTheme, setLocale, t } = useApp();
  useEffect(() => {
    if (user && mustChangePassword && pathname !== "/settings") router.replace("/settings?forcePasswordChange=1");
  }, [user, mustChangePassword, pathname, router]);
  const display = user?.displayName || user?.email || "Thành viên";
  const isActive = (href: string) => href === "/" ? pathname === "/" : pathname.startsWith(href);
  return <div className="app-shell workspace">
    <aside className="sidebar">
      <Brand />
      <div className="nav-label">Workspace</div>
      <nav className="nav-list">{nav.map(item => { const Icon = item.icon; return <Link key={item.href} href={item.href} className={`nav-link ${isActive(item.href) ? "active" : ""}`}><Icon size={18}/>{t(item.key)}</Link>; })}</nav>
      <div className="nav-label">Personal</div>
      <nav className="nav-list">{secondary.map(item => { const Icon = item.icon; return <Link key={item.href} href={item.href} className={`nav-link ${isActive(item.href) ? "active" : ""}`}><Icon size={18}/>{t(item.key)}</Link>; })}
        {user && (userRole === "admin" || userRole === "super_admin") && <Link href="/admin" className={`nav-link ${isActive("/admin") ? "active" : ""}`}><ShieldCheck size={18}/>{t("admin")}</Link>}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-note"><strong style={{color:"var(--ink)"}}>STP Community</strong><br/>Cùng học hỏi, chia sẻ và tiến bộ mỗi ngày.<div style={{marginTop:9}}><Link href="/about" className="text-link">Tìm hiểu về STP <ChevronRight size={12} style={{verticalAlign:"middle"}}/></Link></div></div>
        <div style={{display:"flex",alignItems:"center",gap:10,padding:"17px 8px 0"}}>
          <div className="avatar">{initials(user?.displayName)}</div><div style={{minWidth:0,flex:1}}><strong style={{display:"block",fontSize:11,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{display}</strong><span className="muted" style={{fontSize:10}}>{user ? "STP Member" : "Khách"}</span></div>
        </div>
      </div>
    </aside>
    <main className="main-area">
      <header className="topbar">
        <div className="topbar-left"><Brand compact/><span className="breadcrumb">{[...nav,...secondary].find(x=>isActive(x.href)) ? t([...nav,...secondary].find(x=>isActive(x.href))!.key) : "STP"}</span></div>
        <div className="top-actions">
          <button className="lang-button" onClick={() => void setLocale(locale === "vi" ? "en" : "vi")} aria-label="Change language"><Languages size={14} style={{verticalAlign:"middle",marginRight:5}}/>{locale.toUpperCase()}</button>
          <button className="icon-button" onClick={() => void setTheme(theme === "light" ? "dark" : "light")} aria-label="Toggle theme">{theme === "light" ? <Moon size={17}/> : <Sun size={17}/>}</button>
          <Link href={user ? "/profile" : "/login"} className="avatar" title={user ? display : "Đăng nhập"}>{initials(user?.displayName)}</Link>
        </div>
      </header>
      <motion.div className="content" key={pathname} initial={{opacity:0,y:9}} animate={{opacity:1,y:0}} transition={{duration:.24,ease:"easeOut"}}>{children}<div className="footer">STP — Share Training Points · A student community project. Not an official TDTU website. · <Link href="/about">About</Link></div></motion.div>
      <nav className="mobile-bottom">{nav.map(item => { const Icon=item.icon; return <Link key={item.href} href={item.href} className={isActive(item.href)?"active":""}><Icon/><span>{t(item.key)}</span></Link>; })}</nav>
    </main>
  </div>;
}
