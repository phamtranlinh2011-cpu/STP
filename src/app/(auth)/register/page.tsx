"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  signInWithCustomToken,
  sendEmailVerification,
  signOut,
} from "firebase/auth";
import { ArrowLeft, Eye, EyeOff, UserPlus } from "lucide-react";
import { auth } from "@/lib/firebase/client";
import { Brand } from "@/components/brand";

function mapRegisterError(caught: unknown): string {
  const code =
    typeof caught === "object" && caught && "code" in caught
      ? String((caught as { code?: unknown }).code)
      : "";
  if (code === "auth/email-already-in-use") {
    return "Gmail này đã được đăng ký tài khoản. Hãy đăng nhập hoặc dùng Google.";
  }
  if (code === "auth/operation-not-allowed") {
    return "Đăng ký bằng Email/Mật khẩu chưa được bật trong Firebase Auth. Vui lòng bật Email/Password trong Firebase Console hoặc liên hệ quản trị viên.";
  }
  if (code === "auth/weak-password") {
    return "Mật khẩu chưa đủ mạnh theo yêu cầu bảo mật.";
  }
  if (code === "auth/invalid-email") {
    return "Địa chỉ Gmail không hợp lệ.";
  }
  if (code === "auth/too-many-requests") {
    return "Bạn đã thao tác quá nhiều lần. Vui lòng thử lại sau.";
  }
  return caught instanceof Error ? caught.message : "Đã có lỗi khi đăng ký.";
}

export default function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agree, setAgree] = useState(false);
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
    if (!agree) {
      setError("Vui lòng đồng ý với quy định và chính sách STP.");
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
          agree,
        }),
      });
      const data = (await response.json()) as {
        message?: string;
        customToken?: string;
      };
      if (!response.ok) throw new Error(data.message || "Không thể tạo tài khoản.");

      if (typeof data.customToken === "string" && data.customToken.length > 0) {
        const credential = await signInWithCustomToken(auth, data.customToken);
        await sendEmailVerification(credential.user);
        await signOut(auth);
        setDone(true);
        return;
      }



      throw new Error("Không thể khởi tạo phiên đăng ký.");
    } catch (caught) {
      setError(mapRegisterError(caught));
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
                  <input id="register-username" name="username" autoComplete="username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_.]{3,20}" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="nguyenvana" />
                </div>
              </div>

              <div className="field">
                <label htmlFor="register-email">Gmail</label>
                <input id="register-email" name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@gmail.com" />
                <small>Chỉ chấp nhận địa chỉ Gmail (@gmail.com).</small>
              </div>

              <div className="field">
                <label htmlFor="register-student-id">Mã sinh viên</label>
                <input id="register-student-id" name="studentId" required minLength={5} maxLength={20} pattern="(?:[A-Za-z0-9]|-){5,20}" value={studentId} onChange={(event) => setStudentId(event.target.value.toUpperCase())} placeholder="TDTU student ID" />
                <small>Mã sinh viên chỉ được sử dụng cho một tài khoản.</small>
              </div>

              <div className="form-grid register-grid">
                <div className="field">
                  <label htmlFor="register-password">Mật khẩu</label>
                  <div className="password-wrap">
                    <input id="register-password" name="password" type={showPassword ? "text" : "password"} required minLength={10} maxLength={64} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Tối thiểu 10 ký tự" />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="register-confirm-password">Xác nhận mật khẩu</label>
                  <div className="password-wrap">
                    <input id="register-confirm-password" name="confirmPassword" type={showConfirm ? "text" : "password"} required minLength={10} maxLength={64} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Nhập lại mật khẩu" />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      aria-label={showConfirm ? "Ẩn mật khẩu xác nhận" : "Hiện mật khẩu xác nhận"}
                      aria-pressed={showConfirm}
                    >
                      {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </div>

              <label className="check-row">
                <input type="checkbox" checked={agree} onChange={(event) => setAgree(event.target.checked)} />
                <span>Tôi đã đọc và đồng ý với <Link className="text-link" href="/terms">Quy định sử dụng STP</Link> và <Link className="text-link" href="/privacy">Chính sách quyền riêng tư</Link>.</span>
              </label>

              {error && <div className="alert" role="alert">{error}</div>}
              <button className="btn btn-primary register-submit" type="submit" disabled={busy}>
                <UserPlus size={15} />{busy ? "Đang tạo tài khoản..." : "Đăng ký STP"}
              </button>
              <p className="muted register-footnote">Đăng ký thành viên cần hoàn tất biểu mẫu để STP lưu hồ sơ và xác nhận điều khoản ở máy chủ. Tài khoản đã đăng ký có thể đăng nhập bằng Google tại trang Đăng nhập.</p>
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
