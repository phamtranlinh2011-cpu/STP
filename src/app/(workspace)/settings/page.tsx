"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut, updatePassword } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { useApp } from "@/components/providers/app-provider";
import { PageHeading } from "@/components/ui/page-heading";
import { Bell, Eye, Hash, Languages, LogOut, Moon, SlidersHorizontal, Sparkles, Sun, UserRound } from "lucide-react";

export default function SettingsPage() {
  const router = useRouter();
  const { user, memberId, theme, locale, preferences, setTheme, setLocale, updatePreferences } = useApp();
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [prefMessage, setPrefMessage] = useState("");
  const [forcePasswordChange, setForcePasswordChange] = useState(false);
  const [busy, setBusy] = useState(false);
  const [completionPending, setCompletionPending] = useState(false);

  useEffect(() => {
    let active = true;
    async function check() {
      if (!auth?.currentUser) return;
      try {
        const current = auth.currentUser;
        const result = await current.getIdTokenResult(true);
        const required = result.claims.mustChangePassword === true;
        if (active) setForcePasswordChange(required || new URLSearchParams(window.location.search).get("forcePasswordChange") === "1");
        if (required) {
          const token = await current.getIdToken();
          const response = await fetch("/api/account/complete-password-change", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
          if (response.ok) {
            await current.getIdToken(true);
            if (active) {
              setForcePasswordChange(false);
              window.history.replaceState({}, "", "/settings");
            }
          }
        }
      } catch { /* Auth state will show the normal settings view. */ }
    }
    void check();
    return () => { active = false; };
  }, [user]);

  async function finishForcedChange() {
    if (!auth?.currentUser) return;
    const token = await auth.currentUser.getIdToken(true);
    const response = await fetch("/api/account/complete-password-change", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error("Mật khẩu mới chưa được xác nhận trên Firebase.");
    await auth.currentUser.getIdToken(true);
    setForcePasswordChange(false);
    setCompletionPending(false);
    window.history.replaceState({}, "", "/settings");
  }

  async function changePassword() {
    if (!auth?.currentUser || password.length < 10) {
      setMessage("Mật khẩu mới cần ít nhất 10 ký tự.");
      return;
    }
    setBusy(true);
    let passwordWasUpdated = false;
    try {
      await updatePassword(auth.currentUser, password);
      passwordWasUpdated = true;
      setPassword("");
      if (forcePasswordChange) {
        setCompletionPending(true);
        await finishForcedChange();
      }
      setMessage("Đã cập nhật mật khẩu.");
    } catch {
      setMessage(passwordWasUpdated ? "Mật khẩu đã được cập nhật. Hãy tải lại trang hoặc thử hoàn tất bước bảo mật lần nữa." : "Không thể đổi mật khẩu. Nếu phiên đăng nhập đã cũ, hãy đăng nhập lại rồi thử.");
    } finally {
      setBusy(false);
    }
  }

  async function togglePref(key: "emailNotifications" | "drlReminders" | "reducedMotion" | "compactMode", value: boolean) {
    setPrefMessage("");
    await updatePreferences({ [key]: value });
    setPrefMessage("Đã lưu tùy chọn cài đặt.");
  }

  async function logout() {
    if (auth) await signOut(auth);
    router.push("/");
  }

  return <>
    <PageHeading eyebrow="PREFERENCES" title="Cài đặt" description="Tùy chỉnh trải nghiệm STP, thông báo và quản lý tài khoản của bạn." />
    <div className="grid two-col">
      <section className="card card-pad">
        <div className="panel-head"><h2 className="section-title">Giao diện</h2><Sun size={19} color="var(--blue)" /></div>
        <p className="muted" style={{ fontSize: 12 }}>Chọn chế độ hiển thị cho website.</p>
        <div className="toolbar" style={{ marginTop: 15 }}>
          <button className={`btn ${theme === "light" ? "btn-primary" : "btn-outline"}`} onClick={() => void setTheme("light")}><Sun size={15} />Sáng</button>
          <button className={`btn ${theme === "dark" ? "btn-primary" : "btn-outline"}`} onClick={() => void setTheme("dark")}><Moon size={15} />Tối</button>
        </div>
        <div className="divider-label">Ngôn ngữ</div>
        <div className="toolbar">
          <button className={`btn ${locale === "vi" ? "btn-primary" : "btn-outline"}`} onClick={() => void setLocale("vi")}><Languages size={15} />Tiếng Việt</button>
          <button className={`btn ${locale === "en" ? "btn-primary" : "btn-outline"}`} onClick={() => void setLocale("en")}><Languages size={15} />English</button>
        </div>
        <div className="divider-label">Hiệu ứng & Hiển thị</div>
        <div className="list">
          <label className="list-row" style={{ cursor: "pointer", alignItems: "center" }}>
            <div className="list-icon"><Sparkles size={17} /></div>
            <div className="list-main">
              <strong>Giảm hiệu ứng chuyển động</strong>
              <p>Hạn chế hoạt ảnh chuyển trang để thao tác nhanh hơn.</p>
            </div>
            <input
              type="checkbox"
              checked={preferences.reducedMotion}
              onChange={(e) => void togglePref("reducedMotion", e.target.checked)}
              style={{ accentColor: "var(--blue)", width: 17, height: 17 }}
            />
          </label>
          <label className="list-row" style={{ cursor: "pointer", alignItems: "center" }}>
            <div className="list-icon"><Eye size={17} /></div>
            <div className="list-main">
              <strong>Chế độ hiển thị gọn</strong>
              <p>Thu gọn khoảng cách các thẻ nội dung để xem được nhiều thông tin hơn.</p>
            </div>
            <input
              type="checkbox"
              checked={preferences.compactMode}
              onChange={(e) => void togglePref("compactMode", e.target.checked)}
              style={{ accentColor: "var(--blue)", width: 17, height: 17 }}
            />
          </label>
        </div>
      </section>

      <section className="card card-pad">
        {forcePasswordChange && <div className="notice" style={{ marginBottom: 16 }}><strong>Yêu cầu bảo mật:</strong> Đây là mật khẩu khởi tạo. Bạn phải đổi sang mật khẩu mới có ít nhất 10 ký tự trước khi tiếp tục sử dụng tài khoản quản trị.</div>}
        <div className="panel-head"><h2 className="section-title">Tài khoản</h2><UserRound size={19} color="var(--blue)" /></div>
        <p className="muted" style={{ fontSize: 12 }}>Đang đăng nhập: <strong style={{ color: "var(--ink)" }}>{user?.email || "Chưa đăng nhập"}</strong></p>
        {memberId && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 12, padding: "10px 12px", borderRadius: 12, background: "var(--surface-2)" }}>
            <span className="muted" style={{ fontSize: 12 }}><Hash size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />Mã thành viên: <strong style={{ color: "var(--ink)" }}>#{memberId}</strong></span>
            <Link href={`/profile/${memberId}`} className="text-link">Xem hồ sơ</Link>
          </div>
        )}
        <div className="field" style={{ marginTop: 18 }}><label>Mật khẩu mới</label><input type="password" minLength={10} maxLength={64} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Tối thiểu 10 ký tự" /></div>
        <button className="btn btn-primary" onClick={changePassword} disabled={!user || busy || password.length < 10}>{busy ? "Đang cập nhật..." : "Cập nhật mật khẩu"}</button>
        {message && <div className="alert" style={{ marginTop: 13 }}>{message}</div>}
        {forcePasswordChange && completionPending && <button className="btn btn-outline" style={{ marginTop: 10 }} onClick={async () => { setBusy(true); try { await finishForcedChange(); setMessage("Đã hoàn tất bước bảo mật."); } catch { setMessage("Firebase chưa xác nhận mật khẩu mới. Hãy thử lại."); } finally { setBusy(false); } }} disabled={busy}>Thử hoàn tất bước bảo mật</button>}
        <div className="divider-label">Phiên đăng nhập</div>
        <button className="btn btn-danger" onClick={logout}><LogOut size={15} />Đăng xuất</button>
      </section>
    </div>

    <section className="card card-pad" style={{ marginTop: 18 }}>
      <div className="panel-head">
        <div>
          <h2 className="section-title">Thông báo & Nhắc nhở</h2>
          <p className="section-subtitle">Tùy chỉnh các thông báo bạn muốn nhận từ STP</p>
        </div>
        <SlidersHorizontal size={18} color="var(--blue)" />
      </div>
      <div className="list">
        <label className="list-row" style={{ cursor: "pointer", alignItems: "center" }}>
          <div className="list-icon"><Bell size={17} /></div>
          <div className="list-main">
            <strong>Thông báo hoạt động Forum</strong>
            <p>Nhận thông báo khi có phản hồi hoặc bài viết nổi bật mới.</p>
          </div>
          <input
            type="checkbox"
            checked={preferences.emailNotifications}
            onChange={(e) => void togglePref("emailNotifications", e.target.checked)}
            style={{ accentColor: "var(--blue)", width: 17, height: 17 }}
          />
        </label>
        <label className="list-row" style={{ cursor: "pointer", alignItems: "center" }}>
          <div className="list-icon"><Bell size={17} /></div>
          <div className="list-main">
            <strong>Nhắc nhở cập nhật điểm rèn luyện (DRL)</strong>
            <p>Nhắc theo dõi tiến độ điểm rèn luyện định kỳ theo học kỳ.</p>
          </div>
          <input
            type="checkbox"
            checked={preferences.drlReminders}
            onChange={(e) => void togglePref("drlReminders", e.target.checked)}
            style={{ accentColor: "var(--blue)", width: 17, height: 17 }}
          />
        </label>
      </div>
      {prefMessage && <div className="alert success" style={{ marginTop: 14 }}>{prefMessage}</div>}
    </section>

    <section className="card card-pad" style={{ marginTop: 18 }}>
      <h2 className="section-title">Quyền riêng tư</h2>
      <p className="muted" style={{ fontSize: 12 }}>Mã sinh viên và thông tin xác minh được lưu ở khu vực riêng tư, không hiển thị công khai trong hồ sơ. STP không yêu cầu mật khẩu cổng sinh viên trong phiên bản hiện tại.</p>
    </section>
  </>;
}
