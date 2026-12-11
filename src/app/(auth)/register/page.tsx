"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import {
  createUserWithEmailAndPassword,
  signInWithCustomToken,
  signOut,
  updateProfile,
} from "firebase/auth";
import { ArrowLeft, Eye, EyeOff, UserPlus } from "lucide-react";
import { auth, db } from "@/lib/firebase/client";
import { savePendingRegistrationDraft } from "@/lib/firebase/onboarding";
import { sendLocalizedVerificationEmail } from "@/lib/firebase/verification-email";
import { getServerCapabilities } from "@/lib/server-capabilities";
import { Brand } from "@/components/brand";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { useApp } from "@/components/providers/app-provider";

const TURNSTILE_SITE_KEY = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();

function mapRegisterError(caught: unknown, isEn: boolean): string {
  const code =
    typeof caught === "object" && caught && "code" in caught
      ? String((caught as { code?: unknown }).code)
      : "";
  if (code === "auth/email-already-in-use") {
    return isEn ? "This email is already registered. Please sign in." : "Gmail này đã được đăng ký tài khoản. Hãy đăng nhập hoặc dùng Google.";
  }
  if (code === "auth/operation-not-allowed") {
    return isEn ? "Email/password registration is disabled in Firebase Authentication. Contact an administrator." : "Đăng ký bằng Email/Mật khẩu chưa được bật trong Firebase Auth. Vui lòng bật Email/Password trong Firebase Console hoặc liên hệ quản trị viên.";
  }
  if (code === "auth/weak-password") {
    return isEn ? "The password does not meet the security requirements." : "Mật khẩu chưa đủ mạnh theo yêu cầu bảo mật.";
  }
  if (code === "auth/invalid-email") {
    return isEn ? "The email address is invalid." : "Địa chỉ Gmail không hợp lệ.";
  }
  if (code === "auth/too-many-requests") {
    return isEn ? "Too many attempts. Please try again later." : "Bạn đã thao tác quá nhiều lần. Vui lòng thử lại sau.";
  }
  return caught instanceof Error ? caught.message : (isEn ? "An error occurred during registration." : "Đã có lỗi khi đăng ký.");
}

export default function RegisterPage() {
  const { locale, setLocale, theme } = useApp();
  const isEn = locale === "en";
  const tr = (vi: string, en: string) => isEn ? en : vi;
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agree, setAgree] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [serverTurnstileSiteKey, setServerTurnstileSiteKey] = useState("");
  const [turnstileRequired, setTurnstileRequired] = useState(Boolean(TURNSTILE_SITE_KEY));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const activeTurnstileSiteKey = TURNSTILE_SITE_KEY || serverTurnstileSiteKey;

  useEffect(() => {
    let active = true;
    void getServerCapabilities().then((caps) => {
      if (!active) return;
      if (caps.turnstileSiteKey) {
        setServerTurnstileSiteKey(caps.turnstileSiteKey);
      }
      setTurnstileRequired(Boolean(TURNSTILE_SITE_KEY || caps.turnstileSiteKey) || caps.turnstileRequired);
    });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!auth) {
      setError(tr("Firebase chưa được cấu hình.", "Firebase is not configured." ));
      return;
    }
    if (password !== confirm) {
      setError(tr("Mật khẩu xác nhận không trùng khớp.", "The passwords do not match." ));
      return;
    }
    if (!agree) {
      setError(tr("Vui lòng đồng ý với quy định và chính sách STP.", "Please accept the STP terms and privacy policy." ));
      return;
    }

    setBusy(true);
    let attemptedTurnstileRequest = false;
    try {
      const cleanFullName = fullName.trim().replace(/\s+/g, " ").slice(0, 60);
      const cleanUsername = username.trim().toLowerCase();
      const cleanEmail = email.trim().toLowerCase();
      const cleanStudentId = studentId.trim().toUpperCase();
      if (cleanFullName.length < 2) throw new Error(tr("Họ và tên cần ít nhất 2 ký tự.", "Full name must contain at least 2 characters."));
      if (!/^[a-z0-9_.]{3,20}$/.test(cleanUsername)) throw new Error(tr("Username cần từ 3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới.", "Username must be 3–20 lowercase letters, numbers, dots or underscores."));
      if (!cleanEmail.endsWith("@gmail.com")) throw new Error(tr("Chỉ chấp nhận địa chỉ Gmail (@gmail.com).", "Only Gmail addresses (@gmail.com) are accepted."));
      if (!/^[A-Z0-9-]{5,20}$/.test(cleanStudentId)) throw new Error(tr("Mã sinh viên không hợp lệ (5–20 ký tự chữ/số).", "Invalid student ID (5–20 alphanumeric characters)."));
      if (password.length < 10) throw new Error(tr("Mật khẩu cần tối thiểu 10 ký tự.", "Password must be at least 10 characters."));

      const caps = await getServerCapabilities();
      const resolvedSiteKey = TURNSTILE_SITE_KEY || caps.turnstileSiteKey || serverTurnstileSiteKey;
      if (caps.turnstileSiteKey && !serverTurnstileSiteKey) {
        setServerTurnstileSiteKey(caps.turnstileSiteKey);
      }
      const effectiveTurnstileRequired = Boolean(resolvedSiteKey) || turnstileRequired || caps.turnstileRequired;
      setTurnstileRequired(effectiveTurnstileRequired);

      if (resolvedSiteKey && !turnstileToken) {
        throw new Error(tr("Vui lòng hoàn tất xác minh bảo mật Cloudflare Turnstile.", "Please complete the Cloudflare Turnstile security check."));
      }
      if (!resolvedSiteKey && effectiveTurnstileRequired) {
        throw new Error(tr("Hệ thống đang yêu cầu xác minh Turnstile nhưng chưa cấu hình Site Key.", "Cloudflare Turnstile is required but NEXT_PUBLIC_TURNSTILE_SITE_KEY is not configured."));
      }

      const useServerApi = caps.serverAuthReady;
      let response: Response | null = null;
      if (useServerApi || effectiveTurnstileRequired) {
        attemptedTurnstileRequest = Boolean(resolvedSiteKey);
        response = await fetch("/api/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: cleanFullName,
            username: cleanUsername,
            email: cleanEmail,
            studentId: cleanStudentId,
            password,
            agree,
            turnstileToken,
          }),
        });
      }

      if (!response) {
        if (effectiveTurnstileRequired) {
          throw new Error(tr("Dịch vụ đăng ký máy chủ hiện chưa sẵn sàng. Vui lòng thử lại sau.", "Server registration service is currently unavailable. Please try again later."));
        }
        const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        try {
          if (db) {
            await savePendingRegistrationDraft(db, credential.user.uid, {
              fullName: cleanFullName,
              username: cleanUsername,
              studentId: cleanStudentId,
            });
          }
          await updateProfile(credential.user, { displayName: cleanFullName });
          await sendLocalizedVerificationEmail(auth, credential.user, locale);
        } finally {
          await signOut(auth).catch(() => undefined);
        }
        setDone(true);
        return;
      }

      const data = (await response.json()) as {
        message?: string;
        customToken?: string;
      };
      if (!response.ok) throw new Error(data.message || tr("Không thể tạo tài khoản.", "Unable to create the account." ));

      if (typeof data.customToken === "string" && data.customToken.length > 0) {
        const credential = await signInWithCustomToken(auth, data.customToken);
        try {
          await sendLocalizedVerificationEmail(auth, credential.user, locale);
        } finally {
          await signOut(auth).catch(() => undefined);
        }
        setDone(true);
        return;
      }

      throw new Error(tr("Không thể khởi tạo phiên đăng ký.", "Unable to initialize the registration session." ));
    } catch (caught) {
      setError(mapRegisterError(caught, isEn));
      if (attemptedTurnstileRequest) {
        setTurnstileToken("");
        setTurnstileResetSignal((prev) => prev + 1);
      }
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
          <h1>{tr("Chia sẻ điều bạn biết. Khám phá điều bạn chưa biết.", "Share what you know. Discover what you do not.")}</h1>
          <p>{tr("Tham gia STP để kết nối, theo dõi điểm rèn luyện và tìm kiếm cơ hội phát triển.", "Join STP to connect, track your progress and discover opportunities.")}</p>
        </div>
        <small>STP · Share Training Points</small>
      </aside>

      <section className="auth-form-side">
        <form className="auth-form" onSubmit={submit}>
        <div className="auth-locale-row"><button type="button" className="lang-button" onClick={() => void setLocale(isEn ? "vi" : "en").catch(() => undefined)} aria-label={isEn ? "Switch to Vietnamese" : "Chuyển sang tiếng Anh"}>{isEn ? "EN · Tiếng Việt" : "VI · English"}</button></div>
          <Link href="/" className="text-link auth-back-link">
            <ArrowLeft size={13} />{tr("Về trang chủ", "Back to home")}
          </Link>
          <h2 style={{ marginTop: 18 }}>{tr("Tạo tài khoản", "Create account")}</h2>
          <p>{tr("Đăng ký thành viên STP bằng thông tin sinh viên.", "Register for STP using your student information.")}</p>

          {done ? (
            <div className="alert success">
              <strong>{tr("Đăng ký thành công!", "Registration successful!")}</strong><br />
              {tr("STP đã gửi email xác minh tới", "STP sent a verification email to")} {email}. {tr("Hãy mở Gmail và xác minh trước khi đăng nhập.", "Open your inbox and verify your email before signing in.")}
            </div>
          ) : (
            <>
              <div className="form-grid register-grid">
                <div className="field">
                  <label htmlFor="register-fullname">{tr("Họ và tên", "Full name")}</label>
                  <input id="register-fullname" name="fullName" autoComplete="name" required minLength={2} maxLength={60} value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder={tr("Nguyễn Văn A", "Alex Nguyen")} />
                </div>
                <div className="field">
                  <label htmlFor="register-username">Username</label>
                  <input id="register-username" name="username" autoComplete="username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_.]{3,20}" value={username} onChange={(event) => setUsername(event.target.value)} placeholder={tr("nguyenvana", "alexnguyen")} />
                </div>
              </div>

              <div className="field">
                <label htmlFor="register-email">{tr("Gmail", "Email")}</label>
                <input id="register-email" name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@gmail.com" />
                <small>{tr("Chỉ chấp nhận địa chỉ Gmail (@gmail.com).", "Only Gmail addresses (@gmail.com) are accepted.")}</small>
              </div>

              <div className="field">
                <label htmlFor="register-student-id">{tr("Mã sinh viên", "Student ID")}</label>
                <input id="register-student-id" name="studentId" required minLength={5} maxLength={20} pattern="(?:[A-Za-z0-9]|-){5,20}" value={studentId} onChange={(event) => setStudentId(event.target.value.toUpperCase())} placeholder={tr("Mã sinh viên TDTU", "TDTU student ID")} />
                <small>{tr("Mã sinh viên chỉ được sử dụng cho một tài khoản.", "Each student ID can only be used for one account.")}</small>
              </div>

              <div className="form-grid register-grid">
                <div className="field">
                  <label htmlFor="register-password">{tr("Mật khẩu", "Password")}</label>
                  <div className="password-wrap">
                    <input id="register-password" name="password" type={showPassword ? "text" : "password"} required minLength={10} maxLength={64} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={tr("Tối thiểu 10 ký tự", "At least 10 characters")} />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? tr("Ẩn mật khẩu", "Hide password" ) : tr("Hiện mật khẩu", "Show password" )}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="register-confirm-password">{tr("Xác nhận mật khẩu", "Confirm password")}</label>
                  <div className="password-wrap">
                    <input id="register-confirm-password" name="confirmPassword" type={showConfirm ? "text" : "password"} required minLength={10} maxLength={64} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder={tr("Nhập lại mật khẩu", "Re-enter your password")} />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      aria-label={showConfirm ? tr("Ẩn mật khẩu xác nhận", "Hide confirmation password" ) : tr("Hiện mật khẩu xác nhận", "Show confirmation password" )}
                      aria-pressed={showConfirm}
                    >
                      {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </div>

              <label className="check-row">
                <input type="checkbox" checked={agree} onChange={(event) => setAgree(event.target.checked)} />
                <span>{tr("Tôi đã đọc và đồng ý với", "I have read and agree to the")} <Link className="text-link" href="/terms">{tr("Quy định sử dụng STP", "STP Terms of Use")}</Link> {tr("và", "and")} <Link className="text-link" href="/privacy">{tr("Chính sách quyền riêng tư", "Privacy Policy")}</Link>.</span>
              </label>

              {activeTurnstileSiteKey ? (
                <TurnstileWidget
                  siteKey={activeTurnstileSiteKey}
                  action="register"
                  theme={theme === "dark" ? "dark" : "light"}
                  language={isEn ? "en" : "vi"}
                  resetSignal={turnstileResetSignal}
                  onTokenChange={setTurnstileToken}
                  onError={(msg) => setError(msg)}
                />
              ) : turnstileRequired && !error ? (
                <div className="alert" role="alert">
                  {tr(
                    "Máy chủ đang bật xác minh Cloudflare Turnstile nhưng chưa cấu hình NEXT_PUBLIC_TURNSTILE_SITE_KEY.",
                    "Cloudflare Turnstile is required on registration, but NEXT_PUBLIC_TURNSTILE_SITE_KEY is missing.",
                  )}
                </div>
              ) : null}

              {error && <div className="alert" role="alert">{error}</div>}
              <button className="btn btn-primary register-submit" type="submit" disabled={busy}>
                <UserPlus size={15} />{busy ? tr("Đang tạo tài khoản...", "Creating account..." ) : tr("Đăng ký STP", "Register for STP" )}
              </button>
              <p className="muted register-footnote">{tr("Đăng ký thành viên cần hoàn tất biểu mẫu để STP lưu hồ sơ và xác nhận điều khoản ở máy chủ. Tài khoản đã đăng ký có thể đăng nhập bằng Google tại trang Đăng nhập.", "Member registration requires the full form so STP can store your profile and record acceptance on the server. Existing members can use Google on the sign-in page.")}</p>
            </>
          )}

          <div className="divider-label">{tr("Đã có tài khoản?", "Already have an account?")}</div>
          <Link href="/login" className="btn btn-outline register-login-link">{tr("Đăng nhập", "Sign in")}</Link>
          <p className="muted register-footnote">{tr("Thông tin họ tên và mã sinh viên cần được đối chiếu với nguồn dữ liệu chính thức hoặc quy trình duyệt của quản trị viên; kiểm tra định dạng không chứng minh danh tính thật.", "Your name and student ID must be verified against an official source or administrator review; format validation alone does not prove identity.")}</p>
        </form>
      </section>
    </div>
  );
}
