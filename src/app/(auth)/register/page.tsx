"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Turnstile } from "@marsidev/react-turnstile";
import { signInWithCustomToken, signInWithPopup, sendEmailVerification, signOut } from "firebase/auth";
import { ArrowLeft, UserPlus } from "lucide-react";
import { auth, googleProvider } from "@/lib/firebase/client";
import { Brand } from "@/components/brand";

const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";
const localCaptchaBypass = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_TURNSTILE_DEV_BYPASS === "true";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [notBot, setNotBot] = useState(false);
  const [agree, setAgree] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!auth) {
      setError("Firebase chưa được cấu hình.");
      return;
    }
    if (password !== confirm) {
      setError("Mật khẩu xác nhận không trùng khớp.");
      return;
    }
    if (!notBot || !agree) {
      setError("Vui lòng xác nhận các điều kiện bắt buộc.");
      return;
    }
    if (!captcha && !localCaptchaBypass) {
      setError("Vui lòng hoàn thành bước xác nhận không phải bot.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          username,
          email,
          studentId,
          password,
          notBot,
          agree,
          captchaToken: localCaptchaBypass ? "local-dev-bypass" : captcha,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Không thể tạo tài khoản.");

      const credential = await signInWithCustomToken(auth, data.customToken);
      await sendEmailVerification(credential.user);
      await signOut(auth);
      setDone(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Đã có lỗi khi đăng ký.");
      // Turnstile tokens are single-use; replace the widget so the user can retry.
      setCaptcha("");
      if (siteKey) setCaptchaKey((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function registerWithGoogle() {
    setError("");
    if (!auth) {
      setError("Firebase chưa được cấu hình.");
      return;
    }
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      router.push("/");
    } catch {
      setError("Không thể đăng ký nhanh bằng Google. Hãy thử lại.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <aside className="auth-aside">
        <Brand />
        <div className="auth-aside-message">
          <div className="hero-kicker">YOUR STUDENT COMMUNITY</div>
          <h1>Chia sẻ điều bạn biết. Khám phá điều bạn chưa biết.</h1>
          <p>Tham gia STP để kết nối, theo dõi điểm rèn luyện và tìm kiếm cơ hội phát triển.</p>
        </div>
        <small>STP · Share Training Points</small>
      </aside>

      <section className="auth-form-side">
        <form className="auth-form" onSubmit={submit}>
          <Link href="/" className="text-link auth-back-link">
            <ArrowLeft size={13} /> Về trang chủ
          </Link>
          <h2 style={{ marginTop: 18 }}>Tạo tài khoản</h2>
          <p>Đăng ký thành viên STP bằng thông tin sinh viên.</p>

          {done ? (
            <div className="alert success">
              <strong>Đăng ký thành công!</strong><br />
              STP đã gửi email xác minh tới {email}. Hãy mở Gmail và xác minh trước khi đăng nhập.
            </div>
          ) : (
            <>
              <div className="form-grid register-grid">
                <div className="field">
                  <label htmlFor="register-fullname">Họ và tên</label>
                  <input id="register-fullname" name="fullName" autoComplete="name" required minLength={2} maxLength={60} value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Nguyễn Văn A" />
                </div>
                <div className="field">
                  <label htmlFor="register-username">Username</label>
                  <input id="register-username" name="username" autoComplete="username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_\.]{3,20}" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="nguyenvana" />
                </div>
              </div>

              <div className="field">
                <label htmlFor="register-email">Gmail</label>
                <input id="register-email" name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@gmail.com" />
                <small>Chỉ chấp nhận địa chỉ Gmail (@gmail.com).</small>
              </div>

              <div className="field">
                <label htmlFor="register-student-id">Mã sinh viên</label>
                <input id="register-student-id" name="studentId" required minLength={5} maxLength={20} pattern="[A-Za-z0-9-]{5,20}" value={studentId} onChange={(event) => setStudentId(event.target.value.toUpperCase())} placeholder="TDTU student ID" />
                <small>Mã sinh viên chỉ được sử dụng cho một tài khoản.</small>
              </div>

              <div className="form-grid register-grid">
                <div className="field">
                  <label htmlFor="register-password">Mật khẩu</label>
                  <input id="register-password" name="password" type="password" required minLength={10} maxLength={64} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Tối thiểu 10 ký tự" />
                </div>
                <div className="field">
                  <label htmlFor="register-confirm-password">Xác nhận mật khẩu</label>
                  <input id="register-confirm-password" name="confirmPassword" type="password" required minLength={10} maxLength={64} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Nhập lại mật khẩu" />
                </div>
              </div>

              <label className="check-row">
                <input type="checkbox" checked={notBot} onChange={(event) => setNotBot(event.target.checked)} />
                <span>Tôi xác nhận thông tin đăng ký do tôi cung cấp và không sử dụng website để spam hoặc giả mạo.</span>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={agree} onChange={(event) => setAgree(event.target.checked)} />
                <span>Tôi đã đọc và đồng ý với <Link className="text-link" href="/terms">Quy định sử dụng STP</Link> và <Link className="text-link" href="/privacy">Chính sách quyền riêng tư</Link>.</span>
              </label>

              <div className="register-captcha">
                {siteKey ? (
                  <Turnstile key={captchaKey} siteKey={siteKey} onSuccess={setCaptcha} onExpire={() => setCaptcha("")} options={{ theme: "auto" }} />
                ) : localCaptchaBypass ? (
                  <div className="notice">Đang bật bypass CAPTCHA chỉ dành cho localhost. Không bật cờ này trên production.</div>
                ) : (
                  <div className="notice">Chưa cấu hình Cloudflare Turnstile. Bạn có thể dùng đăng nhập nhanh bằng Google bên dưới hoặc thêm NEXT_PUBLIC_TURNSTILE_SITE_KEY vào .env.local.</div>
                )}
              </div>

              {error && <div className="alert" role="alert">{error}</div>}
              <button className="btn btn-primary register-submit" type="submit" disabled={busy || (!siteKey && !localCaptchaBypass)}>
                <UserPlus size={15} />{busy ? "Đang tạo tài khoản..." : "Đăng ký STP"}
              </button>
              <div className="divider-label">Hoặc</div>
              <button type="button" className="btn btn-outline register-login-link" onClick={registerWithGoogle} disabled={busy}>
                Tiếp tục với Google
              </button>
            </>
          )}

          <div className="divider-label">Đã có tài khoản?</div>
          <Link href="/login" className="btn btn-outline register-login-link">Đăng nhập</Link>
          <p className="muted register-footnote">Thông tin họ tên và mã sinh viên cần được đối chiếu với nguồn dữ liệu chính thức hoặc quy trình duyệt của quản trị viên; kiểm tra định dạng không chứng minh danh tính thật.</p>
        </form>
      </section>
    </div>
  );
}
