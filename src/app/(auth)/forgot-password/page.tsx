"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { ArrowLeft, Mail } from "lucide-react";
import { auth } from "@/lib/firebase/client";
import { Brand } from "@/components/brand";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!auth) {
      setError("Firebase chưa được cấu hình. Hãy kiểm tra file .env.local.");
      return;
    }

    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      setMessage("Nếu Gmail tồn tại trong hệ thống, hướng dẫn khôi phục sẽ được gửi tới hộp thư của bạn.");
    } catch {
      // Keep the response generic to avoid revealing whether an email is registered.
      setMessage("Nếu Gmail tồn tại trong hệ thống, hướng dẫn khôi phục sẽ được gửi tới hộp thư của bạn.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-wrap">
    <aside className="auth-aside">
      <Brand />
      <div><div className="hero-kicker">ACCOUNT RECOVERY</div><h1>Khôi phục quyền truy cập an toàn.</h1><p>STP gửi hướng dẫn đặt lại mật khẩu tới Gmail đã đăng ký.</p></div>
      <small>STP · Share Training Points</small>
    </aside>
    <section className="auth-form-side">
      <form className="auth-form" onSubmit={submit}>
        <Link href="/login" className="text-link"><ArrowLeft size={13} style={{ verticalAlign: "middle" }} /> Quay lại đăng nhập</Link>
        <h2 style={{ marginTop: 22 }}>Quên mật khẩu?</h2>
        <p>Nhập Gmail để nhận liên kết đặt lại mật khẩu.</p>
        <div className="field"><label htmlFor="recovery-email">Gmail</label><input id="recovery-email" type="email" required maxLength={254} autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="name@gmail.com" /></div>
        {error && <div className="alert" role="alert">{error}</div>}
        {message && <div className="alert success" role="status">{message}</div>}
        <button className="btn btn-primary" type="submit" style={{ width: "100%" }} disabled={busy}><Mail size={15} />{busy ? "Đang gửi..." : "Gửi liên kết khôi phục"}</button>
      </form>
    </section>
  </div>;
}
