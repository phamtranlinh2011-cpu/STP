"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut, updatePassword } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { useApp } from "@/components/providers/app-provider";
import { PageHeading } from "@/components/ui/page-heading";
import { Languages, LogOut, Moon, Sun, UserRound } from "lucide-react";

export default function SettingsPage() {
  const router = useRouter();
  const { user, theme, locale, setTheme, setLocale } = useApp();
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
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

  async function logout() {
    if (auth) await signOut(auth);
    router.push("/");
  }

  return <>
    <PageHeading eyebrow="PREFERENCES" title="Cài đặt" description="Tùy chỉnh trải nghiệm STP và quản lý tài khoản của bạn." />
    <div className="grid two-col">
      <section className="card card-pad"><div className="panel-head"><h2 className="section-title">Giao diện</h2><Sun size={19} color="var(--blue)" /></div><p className="muted" style={{ fontSize: 12 }}>Chọn chế độ hiển thị cho website.</p><div className="toolbar" style={{ marginTop: 15 }}><button className={`btn ${theme === "light" ? "btn-primary" : "btn-outline"}`} onClick={() => void setTheme("light")}><Sun size={15} />Sáng</button><button className={`btn ${theme === "dark" ? "btn-primary" : "btn-outline"}`} onClick={() => void setTheme("dark")}><Moon size={15} />Tối</button></div><div className="divider-label">Ngôn ngữ</div><div className="toolbar"><button className={`btn ${locale === "vi" ? "btn-primary" : "btn-outline"}`} onClick={() => void setLocale("vi")}><Languages size={15} />Tiếng Việt</button><button className={`btn ${locale === "en" ? "btn-primary" : "btn-outline"}`} onClick={() => void setLocale("en")}><Languages size={15} />English</button></div></section>
      <section className="card card-pad">{forcePasswordChange && <div className="notice" style={{ marginBottom: 16 }}><strong>Yêu cầu bảo mật:</strong> Đây là mật khẩu khởi tạo. Bạn phải đổi sang mật khẩu mới có ít nhất 10 ký tự trước khi tiếp tục sử dụng tài khoản quản trị.</div>}<div className="panel-head"><h2 className="section-title">Tài khoản</h2><UserRound size={19} color="var(--blue)" /></div><p className="muted" style={{ fontSize: 12 }}>Đang đăng nhập: <strong style={{ color: "var(--ink)" }}>{user?.email || "Chưa đăng nhập"}</strong></p><div className="field" style={{ marginTop: 18 }}><label>Mật khẩu mới</label><input type="password" minLength={10} maxLength={64} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Tối thiểu 10 ký tự" /></div><button className="btn btn-primary" onClick={changePassword} disabled={!user || busy || password.length < 10}>{busy ? "Đang cập nhật..." : "Cập nhật mật khẩu"}</button>{message && <div className="alert" style={{ marginTop: 13 }}>{message}</div>}{forcePasswordChange && completionPending && <button className="btn btn-outline" style={{ marginTop: 10 }} onClick={async () => { setBusy(true); try { await finishForcedChange(); setMessage("Đã hoàn tất bước bảo mật."); } catch { setMessage("Firebase chưa xác nhận mật khẩu mới. Hãy thử lại."); } finally { setBusy(false); } }} disabled={busy}>Thử hoàn tất bước bảo mật</button>}<div className="divider-label">Phiên đăng nhập</div><button className="btn btn-danger" onClick={logout}><LogOut size={15} />Đăng xuất</button></section>
    </div>
    <section className="card card-pad" style={{ marginTop: 18 }}><h2 className="section-title">Quyền riêng tư</h2><p className="muted" style={{ fontSize: 12 }}>Mã sinh viên và thông tin xác minh được lưu ở khu vực riêng tư, không hiển thị công khai trong hồ sơ. STP không yêu cầu mật khẩu cổng sinh viên trong phiên bản hiện tại.</p></section>
  </>;
}
