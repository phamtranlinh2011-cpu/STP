"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Bell, BookOpen, BriefcaseBusiness, ChartNoAxesCombined, House, Info, Languages, LockKeyhole, MessagesSquare, Moon, Newspaper, Settings, ShieldCheck, Sun, UserRound, Wrench, Bookmark, Trophy } from "lucide-react";
import { Brand } from "@/components/brand";
import { GlobalSearch } from "@/components/layout/global-search";
import { StpAiChat } from "@/components/chat/stp-ai-chat";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { useApp } from "@/components/providers/app-provider";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { initials } from "@/lib/utils";
import { motion } from "motion/react";

const nav = [
  { href: "/", key: "home" as const, icon: House },
  { href: "/drl", key: "drl" as const, icon: ChartNoAxesCombined },
  { href: "/forum", key: "forum" as const, icon: MessagesSquare },
  { href: "/news", key: "news" as const, icon: Newspaper },
  { href: "/opportunities", key: "opportunities" as const, icon: BriefcaseBusiness },
  { href: "/tools", key: "tools" as const, icon: Wrench },
  { href: "/materials", key: "materials" as const, icon: BookOpen },
  { href: "/about", key: "about" as const, icon: Info },
  { href: "/ranking", key: "ranking" as const, icon: Trophy },
];

const GUEST_OPEN_PATHS = new Set(["/", "/about", "/terms", "/privacy"]);

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, authLoading, accountReady, userRole, memberId, mustChangePassword, theme, locale, preferences, setTheme, setLocale, t } = useApp();
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [preferenceError, setPreferenceError] = useState("");


  useEffect(() => {
    if (!db || !user || !user.emailVerified || !accountReady) { return; }
    const unreadQuery = query(collection(db, "notifications"), where("uid", "==", user.uid), where("isRead", "==", false), limit(100));
    return onSnapshot(unreadQuery, snapshot => setUnreadNotifications(snapshot.size), () => setUnreadNotifications(0));
  }, [user, accountReady]);

  useEffect(() => {
    if (user && mustChangePassword && pathname !== "/settings") router.replace("/settings?forcePasswordChange=1");
  }, [user, mustChangePassword, pathname, router]);

  const effectiveUnreadNotifications = user && user.emailVerified ? unreadNotifications : 0;
  const profileHref = memberId ? `/profile/${memberId}` : "/profile";
  const secondary = [
    { href: profileHref, matchPrefix: "/profile", key: "profile" as const, icon: UserRound },
    { href: "/notifications", matchPrefix: "/notifications", key: "notifications" as const, icon: Bell },
    { href: "/settings", matchPrefix: "/settings", key: "settings" as const, icon: Settings },
    { href: "/bookmarks", matchPrefix: "/bookmarks", key: "bookmarks" as const, icon: Bookmark }
  ];

  const display = user?.displayName || user?.email || (locale === "en" ? "Member" : "Thành viên");
  const avatarLabel = initials(user?.displayName || user?.email?.split("@")[0]);
  const isActive = (href: string) => href === "/" ? pathname === "/" : pathname.startsWith(href);
  const isGuestAllowed = GUEST_OPEN_PATHS.has(pathname);
  const showGuestGate = !isGuestAllowed && !authLoading && !user;
  const showAuthWait = !isGuestAllowed && authLoading;

  const activeBreadcrumb =
    nav.find((x) => isActive(x.href)) ??
    secondary.find((x) => pathname.startsWith(x.matchPrefix));

  return <div className="app-shell workspace">
    <Link href="#main-content" className="skip-link">{locale === "en" ? "Skip to main content" : "Bỏ qua điều hướng, đến nội dung chính"}</Link>
    <aside className="sidebar">
      <Brand />
      <div className="nav-label">{locale === "en" ? "Workspace" : "Không gian làm việc"}</div>
      <nav className="nav-list" aria-label={locale === "en" ? "Workspace navigation" : "Điều hướng không gian làm việc"}>{nav.map(item => { const Icon = item.icon; const active = isActive(item.href); return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={`nav-link ${active ? "active" : ""}`}><Icon size={18} aria-hidden="true"/>{t(item.key)}</Link>; })}</nav>
      <div className="nav-label">{locale === "en" ? "Personal" : "Cá nhân"}</div>
      <nav className="nav-list" aria-label={locale === "en" ? "Personal navigation" : "Điều hướng cá nhân"}>{secondary.map(item => { const Icon = item.icon; const active = pathname.startsWith(item.matchPrefix); return <Link key={item.key} href={item.href} aria-current={active ? "page" : undefined} className={`nav-link ${active ? "active" : ""}`}><Icon size={18} aria-hidden="true"/><span>{t(item.key)}</span>{item.key === "notifications" && effectiveUnreadNotifications > 0 && <span className="nav-count">{effectiveUnreadNotifications > 99 ? "99+" : effectiveUnreadNotifications}</span>}</Link>; })}
        {user && (userRole === "admin" || userRole === "super_admin") && <Link href="/admin" aria-current={isActive("/admin") ? "page" : undefined} className={`nav-link ${isActive("/admin") ? "active" : ""}`}><ShieldCheck size={18} aria-hidden="true"/>{t("admin")}</Link>}
      </nav>
      <div className="sidebar-bottom">
        <div style={{display:"flex",alignItems:"center",gap:10,padding:"17px 8px 0"}}>
          <div className="avatar" aria-hidden="true">{avatarLabel}</div>
          <div style={{minWidth:0,flex:1}}>
            <strong style={{display:"block",fontSize:11,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{display}</strong>
            <span className="muted" style={{fontSize:10}}>{user ? (memberId ? `ID #${memberId}` : "STP Member") : (locale === "en" ? "Guest" : "Khách")}</span>
          </div>
        </div>
      </div>
    </aside>
    <main className="main-area">
      <header className="topbar">
        <div className="topbar-left"><Brand compact/><span className="breadcrumb">{activeBreadcrumb ? t(activeBreadcrumb.key) : "STP"}</span></div>
        <div className="top-actions">
          <GlobalSearch />
          <button type="button" className="lang-button" onClick={() => void setLocale(locale === "vi" ? "en" : "vi").catch(() => setPreferenceError(locale === "vi" ? "Could not save language preference." : "Không thể lưu tùy chọn ngôn ngữ."))} aria-label={locale === "en" ? "Change language to Vietnamese" : "Đổi ngôn ngữ sang tiếng Anh"}><Languages size={14} aria-hidden="true" style={{verticalAlign:"middle",marginRight:5}}/>{locale.toUpperCase()}</button>
          <button type="button" className="icon-button" onClick={() => void setTheme(theme === "light" ? "dark" : "light").catch(() => setPreferenceError(locale === "en" ? "Could not save theme preference." : "Không thể lưu tùy chọn giao diện."))} aria-label={locale === "en" ? "Toggle light and dark theme" : "Đổi giao diện sáng và tối"}>{theme === "light" ? <Moon size={17} aria-hidden="true"/> : <Sun size={17} aria-hidden="true"/>}</button>
          <Link href={user ? profileHref : "/login"} className="avatar" title={user ? display : (locale === "en" ? "Sign in" : "Đăng nhập")} aria-label={user ? (locale === "en" ? `Open profile for ${display}` : `Mở hồ sơ của ${display}`) : (locale === "en" ? "Sign in" : "Đăng nhập")}>{avatarLabel}</Link>
          {preferenceError && <span role="alert" className="topbar-preference-error">{preferenceError}</span>}
        </div>
      </header>
      <motion.div id="main-content" tabIndex={-1} className="content" key={pathname} initial={preferences.reducedMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: preferences.reducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}>
        {showAuthWait ? (
          <div className="card card-pad" style={{maxWidth:520,margin:"40px auto",padding:24}}>
            <LoadingSkeleton rows={4} label={t("loading")} />
          </div>
        ) : showGuestGate ? (
          <section className="card card-pad" style={{maxWidth:460,margin:"48px auto",textAlign:"center",padding:"40px 28px"}}>
            <div className="empty-icon" aria-hidden="true" style={{margin:"0 auto 14px"}}><LockKeyhole size={24}/></div>
            <h2 className="section-title" style={{fontSize:20}}>{locale === "en" ? "Sign in to continue" : "Bạn cần đăng nhập để xem nội dung này"}</h2>
            <div style={{marginTop:20}}>
              <Link href="/login" className="btn btn-primary" style={{width:"100%"}}>{locale === "en" ? "Sign in" : "Đăng nhập"}</Link>
            </div>
            <p className="muted" style={{margin:"16px 0 12px",fontSize:13}}>{locale === "en" ? "Don't have an account yet?" : "Bạn chưa có tài khoản?"}</p>
            <Link href="/register" className="btn btn-outline" style={{width:"100%"}}>{locale === "en" ? "Create account" : "Đăng ký"}</Link>
          </section>
        ) : (
          children
        )}
        <div className="footer">STP — Share Training Points · {locale === "en" ? "A student community project. Not an official TDTU website." : "Dự án cộng đồng sinh viên, không phải website chính thức của TDTU."} · <Link href="/about">{locale === "en" ? "About" : "Giới thiệu"}</Link></div>
      </motion.div>
      <nav className="mobile-bottom" aria-label={locale === "en" ? "Primary navigation" : "Điều hướng chính"}>{nav.map(item => { const Icon=item.icon; const active = isActive(item.href); return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={active?"active":""}><Icon aria-hidden="true"/><span>{t(item.key)}</span></Link>; })}</nav>
    </main>
    <StpAiChat />
  </div>;
}
