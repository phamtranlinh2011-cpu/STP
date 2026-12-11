"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { ArrowLeft, Mail } from "lucide-react";
import { auth } from "@/lib/firebase/client";
import { Brand } from "@/components/brand";
import { useApp } from "@/components/providers/app-provider";

export default function ForgotPasswordPage() {
  const { locale, setLocale } = useApp();
  const isEn = locale === "en";
  const tr = (vi: string, en: string) => isEn ? en : vi;
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!auth) {
      setError(tr("Firebase chưa được cấu hình. Hãy kiểm tra file .env.local.", "Firebase is not configured. Check your .env.local file." ));
      return;
    }

    setBusy(true);
    try {
      auth.languageCode = isEn ? "en" : "vi";
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      setMessage(tr("Nếu Gmail tồn tại trong hệ thống, hướng dẫn khôi phục sẽ được gửi tới hộp thư của bạn.", "If this email exists, password recovery instructions will be sent to its inbox." ));
    } catch {
      // Keep the response generic to avoid revealing whether an email is registered.
      setMessage(tr("Nếu Gmail tồn tại trong hệ thống, hướng dẫn khôi phục sẽ được gửi tới hộp thư của bạn.", "If this email exists, password recovery instructions will be sent to its inbox." ));
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-wrap">
    <aside className="auth-aside">
      <Brand />
      <div><div className="hero-kicker">ACCOUNT RECOVERY</div><h1>{tr("Khôi phục quyền truy cập an toàn.", "Recover access securely.")}</h1><p>{tr("STP gửi hướng dẫn đặt lại mật khẩu tới Gmail đã đăng ký.", "STP sends password reset instructions to your registered email.")}</p></div>
      <small>STP · Share Training Points</small>
    </aside>
    <section className="auth-form-side">
      <form className="auth-form" onSubmit={submit}>
        <div className="auth-locale-row"><button type="button" className="lang-button" onClick={() => void setLocale(isEn ? "vi" : "en").catch(() => undefined)} aria-label={isEn ? "Switch to Vietnamese" : "Chuyển sang tiếng Anh"}>{isEn ? "EN · Tiếng Việt" : "VI · English"}</button></div>
        <Link href="/login" className="text-link"><ArrowLeft size={13} style={{ verticalAlign: "middle" }} />{tr("Quay lại đăng nhập", "Back to sign in")}</Link>
        <h2 style={{ marginTop: 22 }}>{tr("Quên mật khẩu?", "Forgot your password?")}</h2>
        <p>{tr("Nhập Gmail để nhận liên kết đặt lại mật khẩu.", "Enter your email to receive a password reset link.")}</p>
        <div className="field"><label htmlFor="recovery-email">{tr("Gmail", "Email")}</label><input id="recovery-email" type="email" required maxLength={254} autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="name@gmail.com" /></div>
        {error && <div className="alert" role="alert">{error}</div>}
        {message && <div className="alert success" role="status">{message}</div>}
        <button className="btn btn-primary" type="submit" style={{ width: "100%" }} disabled={busy}><Mail size={15} />{busy ? tr("Đang gửi...", "Sending..." ) : tr("Gửi liên kết khôi phục", "Send recovery link" )}</button>
      </form>
    </section>
  </div>;
}
