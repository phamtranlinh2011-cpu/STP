"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Ban, Bell, BookOpen, BriefcaseBusiness, ChartNoAxesCombined, Crown, House, Info, Languages, LockKeyhole, LogOut, Menu, MessagesSquare, Moon, Newspaper, Settings, ShieldCheck, Sun, UserRound, Wrench, Bookmark, Trophy, X } from "lucide-react";
import { signOut } from "firebase/auth";
import { Brand } from "@/components/brand";
import { GlobalSearch } from "@/components/layout/global-search";
import { StpAiChat } from "@/components/chat/stp-ai-chat";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { PremiumTick } from "@/components/ui/rank-badge";
import { useApp } from "@/components/providers/app-provider";
import { Timestamp, collection, getDocs, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/client";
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

type FeedSectionKey = "forum" | "news" | "opportunities" | "tools";

const FEED_SECTIONS: ReadonlyArray<{
  key: FeedSectionKey;
  href: string;
  collectionName: string;
  timestampField: "createdAt" | "publishedAt";
  excludeOwnAuthor?: boolean;
}> = [
  { key: "forum", href: "/forum", collectionName: "forumPosts", timestampField: "createdAt", excludeOwnAuthor: true },
  { key: "news", href: "/news", collectionName: "news", timestampField: "publishedAt" },
  { key: "opportunities", href: "/opportunities", collectionName: "opportunities", timestampField: "createdAt" },
  { key: "tools", href: "/tools", collectionName: "tools", timestampField: "createdAt" },
];

const DEFAULT_UNSEEN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const EMPTY_FEED_COUNTS: Record<FeedSectionKey, number> = { forum: 0, news: 0, opportunities: 0, tools: 0 };

function sectionSeenStorageKey(uid: string): string {
  return `stp-section-seen:${uid}`;
}

function readSeenTimestamps(uid: string): Partial<Record<FeedSectionKey, number>> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(sectionSeenStorageKey(uid));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return {};
    const record = parsed as Record<string, unknown>;
    const out: Partial<Record<FeedSectionKey, number>> = {};
    for (const section of FEED_SECTIONS) {
      const value = Number(record[section.key]);
      if (Number.isFinite(value) && value > 0) {
        out[section.key] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeSeenTimestamp(uid: string, key: FeedSectionKey, timestampMs: number) {
  if (typeof window === "undefined") return;
  try {
    const current = readSeenTimestamps(uid);
    current[key] = Math.max(current[key] ?? 0, timestampMs);
    window.localStorage.setItem(sectionSeenStorageKey(uid), JSON.stringify(current));
  } catch {
    // Ignore storage quota/privacy mode errors.
  }
}

function docTimestampMs(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value && typeof (value as { toMillis?: unknown }).toMillis === "function") {
    try { return (value as { toMillis: () => number }).toMillis(); } catch { return 0; }
  }
  if (value && typeof value === "object" && "toDate" in value && typeof (value as { toDate?: unknown }).toDate === "function") {
    try { return (value as { toDate: () => Date }).toDate().getTime(); } catch { return 0; }
  }
  return 0;
}

const GUEST_OPEN_PATHS = new Set(["/", "/about", "/faq", "/terms", "/privacy", "/news", "/opportunities", "/tools", "/materials", "/forum", "/tdtu/nghidinh"]);
const LEGAL_OPEN_PATHS = new Set(["/terms", "/privacy"]);

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, authLoading, accountReady, accountStatus, userRole, userRank, memberId, avatarUrl, mustChangePassword, theme, locale, preferences, setTheme, setLocale, t } = useApp();
  const isSuspended = Boolean(user && accountStatus === "suspended");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [brokenAvatarUrl, setBrokenAvatarUrl] = useState<string | null>(null);
  const [newPostCounts, setNewPostCounts] = useState<Record<FeedSectionKey, number>>(EMPTY_FEED_COUNTS);
  const [preferenceError, setPreferenceError] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const seenMapRef = useRef<Partial<Record<FeedSectionKey, number>>>({});
  const latestPostMsRef = useRef<Partial<Record<FeedSectionKey, number>>>({});
  const lastFeedSyncRef = useRef<{ uid: string; syncedAt: number }>({ uid: "", syncedAt: 0 });
  const pathnameRef = useRef(pathname);
  useEffect(() => { pathnameRef.current = pathname; }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!db || !user || !user.emailVerified || !accountReady || isSuspended) { return; }
    const unreadQuery = query(collection(db, "notifications"), where("uid", "==", user.uid), where("isRead", "==", false), limit(100));
    return onSnapshot(unreadQuery, snapshot => setUnreadNotifications(snapshot.size), () => setUnreadNotifications(0));
  }, [user, accountReady, isSuspended]);

  useEffect(() => {
    if (!db || !user || !user.emailVerified || !accountReady || isSuspended) {
      seenMapRef.current = {};
      latestPostMsRef.current = {};
      lastFeedSyncRef.current = { uid: "", syncedAt: 0 };
      Promise.resolve().then(() => setNewPostCounts(EMPTY_FEED_COUNTS));
      return;
    }

    const now = Date.now();
    const uid = user.uid;
    if (lastFeedSyncRef.current.uid === uid && now - lastFeedSyncRef.current.syncedAt < 180_000) {
      return;
    }
    lastFeedSyncRef.current = { uid, syncedAt: now };

    const database = db;
    const stored = readSeenTimestamps(uid);
    const initialBaseline = now - DEFAULT_UNSEEN_WINDOW_MS;
    const activeSeen: Record<FeedSectionKey, number> = {
      forum: stored.forum ?? initialBaseline,
      news: stored.news ?? initialBaseline,
      opportunities: stored.opportunities ?? initialBaseline,
      tools: stored.tools ?? initialBaseline,
    };
    seenMapRef.current = activeSeen;

    let active = true;

    const syncSection = async (section: (typeof FEED_SECTIONS)[number]) => {
      const sinceMs = activeSeen[section.key];
      const feedQuery = query(
        collection(database, section.collectionName),
        where("status", "==", "published"),
        where(section.timestampField, ">", Timestamp.fromMillis(sinceMs)),
        orderBy(section.timestampField, "desc"),
        limit(100),
      );

      let docs: Array<{ data: () => Record<string, unknown> }>;
      try {
        const snap = await getDocs(feedQuery);
        docs = snap.docs;
      } catch {
        try {
          const fallbackSnap = await getDocs(
            query(collection(database, section.collectionName), where("status", "==", "published"), limit(50)),
          );
          docs = fallbackSnap.docs;
        } catch {
          if (active) {
            setNewPostCounts((current) => (current[section.key] === 0 ? current : { ...current, [section.key]: 0 }));
          }
          return;
        }
      }

      if (!active) return;
      let maxMs = latestPostMsRef.current[section.key] ?? 0;
      let count = 0;
      const currentThreshold = seenMapRef.current[section.key] ?? sinceMs;
      for (const entry of docs) {
        const data = entry.data();
        const tsMs = docTimestampMs(data[section.timestampField]);
        if (tsMs > maxMs) maxMs = tsMs;
        if (tsMs <= currentThreshold) continue;
        if (section.excludeOwnAuthor && data.authorId === uid) continue;
        count += 1;
      }
      latestPostMsRef.current[section.key] = maxMs;

      if (pathnameRef.current.startsWith(section.href)) {
        const stamped = Math.max(Date.now(), maxMs);
        seenMapRef.current[section.key] = stamped;
        writeSeenTimestamp(uid, section.key, stamped);
        setNewPostCounts((current) => (current[section.key] === 0 ? current : { ...current, [section.key]: 0 }));
        return;
      }

      setNewPostCounts((current) => (current[section.key] === count ? current : { ...current, [section.key]: count }));
    };

    void Promise.allSettled(FEED_SECTIONS.map((section) => syncSection(section)));

    return () => {
      active = false;
    };
  }, [user, accountReady, pathname, isSuspended]);

  useEffect(() => {
    if (!user || !user.emailVerified || !accountReady || isSuspended) return;
    const matched = FEED_SECTIONS.find(section => pathname.startsWith(section.href));
    if (!matched) return;
    const stamped = Math.max(Date.now(), latestPostMsRef.current[matched.key] ?? 0);
    seenMapRef.current[matched.key] = stamped;
    writeSeenTimestamp(user.uid, matched.key, stamped);
    Promise.resolve().then(() => {
      setNewPostCounts(current => current[matched.key] === 0 ? current : { ...current, [matched.key]: 0 });
    });
  }, [pathname, user, accountReady, isSuspended]);

  useEffect(() => {
    if (user && !isSuspended && mustChangePassword && pathname !== "/settings") router.replace("/settings?forcePasswordChange=1");
  }, [user, isSuspended, mustChangePassword, pathname, router]);

  async function handleSuspendedSignOut() {
    if (!auth || signingOut) return;
    setSigningOut(true);
    try {
      await signOut(auth);
      router.replace("/login");
    } finally {
      setSigningOut(false);
    }
  }

  const effectiveUnreadNotifications = user && user.emailVerified && !isSuspended ? unreadNotifications : 0;
  const getSectionBadgeCount = (key: (typeof nav)[number]["key"]) => {
    if (!user || !user.emailVerified || isSuspended) return 0;
    if (key === "forum" || key === "news" || key === "opportunities" || key === "tools") {
      return pathname.startsWith(`/${key}`) ? 0 : (newPostCounts[key] || 0);
    }
    return 0;
  };

  const profileHref = memberId ? `/profile/${memberId}` : "/profile";
  const secondary = [
    { href: profileHref, matchPrefix: "/profile", key: "profile" as const, icon: UserRound },
    { href: "/notifications", matchPrefix: "/notifications", key: "notifications" as const, icon: Bell },
    { href: "/settings", matchPrefix: "/settings", key: "settings" as const, icon: Settings },
    { href: "/bookmarks", matchPrefix: "/bookmarks", key: "bookmarks" as const, icon: Bookmark },
    { href: "/upgrade", matchPrefix: "/upgrade", key: "upgrade" as const, icon: Crown },
  ];

  const display = user?.displayName || user?.email || (locale === "en" ? "Member" : "Thành viên");
  const avatarLabel = initials(user?.displayName || user?.email?.split("@")[0]);
  const showAvatarImage = Boolean(user && avatarUrl && brokenAvatarUrl !== avatarUrl);
  const isActive = (href: string) => href === "/" ? pathname === "/" : pathname.startsWith(href);
  const isGuestAllowed = GUEST_OPEN_PATHS.has(pathname);
  const isLegalAllowed = LEGAL_OPEN_PATHS.has(pathname);
  const showSuspendedGate = isSuspended && !isLegalAllowed;
  const showGuestGate = !isGuestAllowed && !authLoading && !user;
  const showAuthWait = !isGuestAllowed && authLoading;

  const activeBreadcrumb =
    nav.find((x) => isActive(x.href)) ??
    secondary.find((x) => pathname.startsWith(x.matchPrefix));

  return <div className="app-shell workspace">
    <Link href="#main-content" className="skip-link">{locale === "en" ? "Skip to main content" : "Bỏ qua điều hướng, đến nội dung chính"}</Link>
    {mobileMenuOpen && <div className="mobile-sidebar-backdrop" aria-hidden="true" onClick={() => setMobileMenuOpen(false)} />}
    <aside id="workspace-sidebar" className={`sidebar ${mobileMenuOpen ? "is-mobile-open" : ""}`}>
      <div className="sidebar-head">
        <Brand />
        <button
          type="button"
          className="icon-button sidebar-mobile-close"
          onClick={() => setMobileMenuOpen(false)}
          aria-label={locale === "en" ? "Close menu" : "Đóng menu"}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="nav-label">{locale === "en" ? "Workspace" : "Không gian làm việc"}</div>
      <nav className="nav-list" aria-label={locale === "en" ? "Workspace navigation" : "Điều hướng không gian làm việc"}>{nav.map(item => { const Icon = item.icon; const active = isActive(item.href); const badgeCount = getSectionBadgeCount(item.key); return <Link key={item.href} href={item.href} onClick={() => setMobileMenuOpen(false)} aria-current={active ? "page" : undefined} className={`nav-link ${active ? "active" : ""}`}><Icon size={18} aria-hidden="true"/><span>{t(item.key)}</span>{badgeCount > 0 && <span className="nav-count" aria-label={locale === "en" ? `${badgeCount} new posts` : `${badgeCount} bài mới`}>{badgeCount > 99 ? "99+" : badgeCount}</span>}</Link>; })}</nav>
      <div className="nav-label">{locale === "en" ? "Personal" : "Cá nhân"}</div>
      <nav className="nav-list" aria-label={locale === "en" ? "Personal navigation" : "Điều hướng cá nhân"}>{secondary.map(item => { const Icon = item.icon; const active = pathname.startsWith(item.matchPrefix); return <Link key={item.key} href={item.href} onClick={() => setMobileMenuOpen(false)} aria-current={active ? "page" : undefined} className={`nav-link ${active ? "active" : ""}`}><Icon size={18} aria-hidden="true"/><span>{t(item.key)}</span>{item.key === "notifications" && effectiveUnreadNotifications > 0 && <span className="nav-count">{effectiveUnreadNotifications > 99 ? "99+" : effectiveUnreadNotifications}</span>}</Link>; })}
        {user && !isSuspended && (userRole === "admin" || userRole === "super_admin") && <Link href="/admin" onClick={() => setMobileMenuOpen(false)} aria-current={isActive("/admin") ? "page" : undefined} className={`nav-link ${isActive("/admin") ? "active" : ""}`}><ShieldCheck size={18} aria-hidden="true"/>{t("admin")}</Link>}
      </nav>
      <div className="sidebar-bottom">
        <div style={{display:"flex",alignItems:"center",gap:10,padding:"17px 8px 0"}}>
          <div className="avatar" aria-hidden="true">
            {showAvatarImage ? <Image src={avatarUrl!} alt="" width={36} height={36} unoptimized className="avatar-image" onError={() => setBrokenAvatarUrl(avatarUrl)} /> : avatarLabel}
          </div>
          <div style={{minWidth:0,flex:1}}>
            <div className="sidebar-user-name">
              <strong>{display}</strong>
              {user && userRank === "premium" && <PremiumTick isEn={locale === "en"} size={14} />}
            </div>
            <span className="muted" style={{fontSize:10}}>{user ? `${memberId ? `ID #${memberId}` : "STP Member"} · ${userRank === "premium" ? "Premium" : "Free"}` : (locale === "en" ? "Guest" : "Khách")}</span>
          </div>
        </div>
      </div>
    </aside>
    <main className="main-area">
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="icon-button mobile-menu-btn"
            onClick={() => setMobileMenuOpen(prev => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="workspace-sidebar"
            aria-label={mobileMenuOpen ? (locale === "en" ? "Close menu" : "Đóng menu") : (locale === "en" ? "Open navigation menu" : "Mở menu điều hướng")}
          >
            {mobileMenuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          </button>
          <Brand compact/><span className="breadcrumb">{activeBreadcrumb ? t(activeBreadcrumb.key) : "STP"}</span>
        </div>
        <div className="top-actions">
          {!isSuspended && <GlobalSearch />}
          <button type="button" className="lang-button" onClick={() => { setPreferenceError(""); void setLocale(locale === "vi" ? "en" : "vi").catch(() => setPreferenceError(locale === "vi" ? "Could not save language preference." : "Không thể lưu tùy chọn ngôn ngữ.")); }} aria-label={locale === "en" ? "Change language to Vietnamese" : "Đổi ngôn ngữ sang tiếng Anh"}><Languages size={14} aria-hidden="true" style={{verticalAlign:"middle",marginRight:5}}/>{locale.toUpperCase()}</button>
          <button type="button" className="icon-button" onClick={() => { setPreferenceError(""); void setTheme(theme === "light" ? "dark" : "light").catch(() => setPreferenceError(locale === "en" ? "Could not save theme preference." : "Không thể lưu tùy chọn giao diện.")); }} aria-label={locale === "en" ? "Toggle light and dark theme" : "Đổi giao diện sáng và tối"}>{theme === "light" ? <Moon size={17} aria-hidden="true"/> : <Sun size={17} aria-hidden="true"/>}</button>
          <Link href={user ? profileHref : "/login"} className="avatar" title={user ? display : (locale === "en" ? "Sign in" : "Đăng nhập")} aria-label={user ? (locale === "en" ? `Open profile for ${display}` : `Mở hồ sơ của ${display}`) : (locale === "en" ? "Sign in" : "Đăng nhập")}>
            {showAvatarImage ? <Image src={avatarUrl!} alt="" width={36} height={36} unoptimized className="avatar-image" onError={() => setBrokenAvatarUrl(avatarUrl)} /> : avatarLabel}
          </Link>
          {preferenceError && <span role="alert" className="topbar-preference-error">{preferenceError}</span>}
        </div>
      </header>
      <motion.div id="main-content" tabIndex={-1} className="content" key={pathname} initial={preferences.reducedMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: preferences.reducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}>
        {showSuspendedGate ? (
          <section className="card card-pad" role="alert" style={{maxWidth:500,margin:"48px auto",textAlign:"center",padding:"40px 28px"}}>
            <div className="empty-icon" aria-hidden="true" style={{margin:"0 auto 14px",background:"color-mix(in srgb,var(--red-ink) 12%,transparent)",color:"var(--red-ink)"}}><Ban size={24}/></div>
            <h2 className="section-title" style={{fontSize:21}}>
              {locale === "en" ? "Account temporarily suspended" : "Tài khoản đang bị tạm khóa"}
            </h2>
            <p className="muted" style={{margin:"10px auto 22px",fontSize:13,maxWidth:400,lineHeight:1.6}}>
              {locale === "en"
                ? "Your STP account has been suspended by an administrator. Access to workspace features, posts, AI chat, and member data is disabled while suspended."
                : "Tài khoản STP của bạn đã bị quản trị viên tạm khóa. Mọi quyền truy cập nội dung, đăng bài, trợ lý AI và dữ liệu thành viên đã bị vô hiệu hóa cho tới khi được mở khóa."}
            </p>
            <div className="toolbar" style={{justifyContent:"center"}}>
              <button type="button" className="btn btn-primary" disabled={signingOut} onClick={() => void handleSuspendedSignOut()}>
                <LogOut size={15} aria-hidden="true" />
                {signingOut ? (locale === "en" ? "Signing out..." : "Đang đăng xuất...") : (locale === "en" ? "Sign out" : "Đăng xuất")}
              </button>
              <Link href="/terms" className="btn btn-outline">{locale === "en" ? "Terms" : "Điều khoản"}</Link>
            </div>
          </section>
        ) : showAuthWait ? (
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
      <nav className="mobile-bottom" aria-label={locale === "en" ? "Primary navigation" : "Điều hướng chính"}>{nav.map(item => { const Icon = item.icon; const active = isActive(item.href); const badgeCount = getSectionBadgeCount(item.key); return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={active?"active":""}><Icon aria-hidden="true"/><span>{t(item.key)}</span>{badgeCount > 0 && <span className="mobile-nav-count" aria-hidden="true">{badgeCount > 99 ? "99+" : badgeCount}</span>}</Link>; })}</nav>
    </main>
    {!isSuspended && <StpAiChat />}
  </div>;
}

