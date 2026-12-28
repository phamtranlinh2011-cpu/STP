"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import {
  signInWithEmailAndPassword,
  signInWithCustomToken,
  signInWithPopup,
  getAdditionalUserInfo,
  deleteUser,
  signOut,
} from "firebase/auth";
import { ArrowLeft, Eye, EyeOff, LockKeyhole } from "lucide-react";
import { auth, db, googleProvider } from "@/lib/firebase/client";
import { ensureClientMemberOnboarding } from "@/lib/firebase/onboarding";
import { sendLocalizedVerificationEmail } from "@/lib/firebase/verification-email";
import { getServerCapabilities, isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { doc, getDoc } from "firebase/firestore";
import { Brand } from "@/components/brand";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { useApp } from "@/components/providers/app-provider";

const TURNSTILE_SITE_KEY = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();

export default function LoginPage() {
  const router = useRouter();
  const { locale, setLocale, theme } = useApp();
  const isEn = locale === "en";
  const tr = (vi: string, en: string) => isEn ? en : vi;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [verifiedNotice, setVerifiedNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [usernameLoginAvailable, setUsernameLoginAvailable] = useState<boolean | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [serverTurnstileSiteKey, setServerTurnstileSiteKey] = useState("");
  const [turnstileRequired, setTurnstileRequired] = useState(Boolean(TURNSTILE_SITE_KEY));

  const activeTurnstileSiteKey = TURNSTILE_SITE_KEY || serverTurnstileSiteKey;
  const isUsernameLogin = email.trim().length > 0 && !email.includes("@");

  useEffect(() => {
    let active = true;
    const isVerifiedRedirect =
      typeof window !== "undefined" && new URLSearchParams(window.location.search).get("verified") === "1";
    void getServerCapabilities()
      .then((caps) => {
        if (!active) return;
        if (isVerifiedRedirect) setVerifiedNotice(true);
        setUsernameLoginAvailable(caps.serverAuthReady);
        if (caps.turnstileSiteKey) {
          setServerTurnstileSiteKey(caps.turnstileSiteKey);
        }
        setTurnstileRequired(Boolean(TURNSTILE_SITE_KEY || caps.turnstileSiteKey) || caps.turnstileRequired);
      })
      .catch(() => {
        if (!active) return;
        if (isVerifiedRedirect) setVerifiedNotice(true);
        setUsernameLoginAvailable(false);
      });
    return () => { active = false; };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!auth) {
      setError(tr("Firebase chưa được cấu hình. Hãy kiểm tra kết nối Firebase.", "Firebase is not configured. Check your Firebase settings." ));
      return;
    }
    setBusy(true);
    try {
      const identifier = email.trim().toLowerCase();
      const credential = identifier.includes("@")
        ? await signInWithEmailAndPassword(auth, identifier, password)
        : await (async () => {
            if (turnstileRequired && activeTurnstileSiteKey && !turnstileToken) {
              throw new Error(tr("Vui lòng hoàn tất xác minh bảo mật Cloudflare Turnstile.", "Please complete the Cloudflare Turnstile security check."));
            }
            const response = await fetch("/api/auth/username-login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ username: identifier, password, turnstileToken }),
            });
            if (response.status === 503) {
              throw new Error(tr("Đăng nhập bằng Username chưa khả dụng trên máy chủ. Vui lòng nhập địa chỉ Gmail của bạn để đăng nhập.", "Username sign-in is not configured on the server. Please sign in with your Gmail address."));
            }
            const data = (await response.json()) as { customToken?: string; message?: string };
            if (!response.ok || typeof data.customToken !== "string" || !data.customToken) {
              if (turnstileRequired && activeTurnstileSiteKey) {
                setTurnstileToken("");
                setTurnstileResetSignal((prev) => prev + 1);
              }
              throw new Error(data.message || tr("Thông tin đăng nhập không chính xác.", "The sign-in details are incorrect." ));
            }
            return signInWithCustomToken(auth, data.customToken);
          })();
      await credential.user.reload();
      if (!credential.user.emailVerified) {
        await sendLocalizedVerificationEmail(auth, credential.user, locale);
        await signOut(auth);
        setError(tr("Email chưa được xác minh. STP đã gửi lại email xác minh cho bạn.", "Your email is not verified. STP has sent another verification email." ));
        return;
      }
      const initialToken = await credential.user.getIdTokenResult();
      if (initialToken.claims.email_verified !== true) {
        await credential.user.getIdToken(true);
      }
      if (!db) {
        await signOut(auth);
        setError(tr("Không thể kiểm tra hồ sơ thành viên. Vui lòng thử lại sau.", "Unable to check your member profile. Please try again." ));
        return;
      }
      let syncStatus = 503;
      try {
        const useServerApi = await isFirebaseAdminAvailable();
        if (useServerApi) {
          const idToken = await credential.user.getIdToken();
          const syncResponse = await fetch("/api/account/sync", {
            method: "POST",
            headers: { Authorization: `Bearer ${idToken}` },
            cache: "no-store",
          });
          syncStatus = syncResponse.status;
          if (!syncResponse.ok && syncStatus !== 503) {
            const syncBody = (await syncResponse.json().catch(() => null)) as { message?: string } | null;
            if (syncBody?.message) {
              throw new Error(syncBody.message);
            }
          }
        }
        if (auth.currentUser?.uid !== credential.user.uid) {
          return;
        }
        let profileSnap = await getDoc(doc(db, "users", credential.user.uid));
        if (!profileSnap.exists() && syncStatus === 503) {
          await ensureClientMemberOnboarding(db, credential.user);
          if (auth.currentUser?.uid !== credential.user.uid) {
            return;
          }
          profileSnap = await getDoc(doc(db, "users", credential.user.uid));
        }
        if (!profileSnap.exists() || profileSnap.data().status !== "active") {
          await signOut(auth);
          setError(profileSnap.exists() && profileSnap.data().status === "suspended"
            ? tr("Tài khoản STP đang bị tạm khóa. Vui lòng liên hệ quản trị viên.", "Your STP account is suspended. Contact an administrator." )
            : tr("Tài khoản chưa hoàn tất đăng ký hoặc chưa được kích hoạt. Vui lòng liên hệ quản trị viên.", "Your registration is incomplete or your account is not active. Contact an administrator." ));
          return;
        }
      } catch (caughtSync) {
        await signOut(auth);
        setError(caughtSync instanceof Error && caughtSync.message
          ? caughtSync.message
          : tr("Không thể xác minh trạng thái tài khoản. Hãy kiểm tra kết nối và thử lại.", "Unable to verify account status. Check your connection and try again." ));
        return;
      }
      const tokenResult = await credential.user.getIdTokenResult(syncStatus !== 503);
      router.push(tokenResult.claims.mustChangePassword === true ? "/settings?forcePasswordChange=1" : "/");
    } catch (caught) {
      const code =
        typeof caught === "object" && caught && "code" in caught
          ? String((caught as { code?: unknown }).code)
          : "";
      if (code === "auth/operation-not-allowed") {
        setError(tr("Đăng nhập bằng Email/Mật khẩu chưa được bật trên Firebase Authentication. Hãy dùng Google bên dưới.", "Email/password sign-in is disabled in Firebase Authentication. Use Google below." ));
      } else if (code.startsWith("auth/")) {
        setError(tr("Gmail hoặc mật khẩu không chính xác, hoặc tài khoản chưa tồn tại.", "Email or password is incorrect, or the account does not exist." ));
      } else {
        setError(caught instanceof Error ? caught.message : tr("Gmail hoặc mật khẩu không chính xác, hoặc tài khoản chưa tồn tại.", "Email or password is incorrect, or the account does not exist." ));
      }
    } finally {
      setBusy(false);
    }
  }

  async function loginWithGoogle() {
    setError("");
    if (!auth) {
      setError(tr("Firebase chưa được cấu hình.", "Firebase is not configured." ));
      return;
    }
    setBusy(true);
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      const isNewGoogleAccount = getAdditionalUserInfo(credential)?.isNewUser === true;
      const useServerApi = await isFirebaseAdminAvailable();
      let syncStatus = 503;
      let syncErrorMessage = "";
      if (useServerApi) {
        const idToken = await credential.user.getIdToken();
        const syncResponse = await fetch("/api/account/sync", {
          method: "POST",
          headers: { Authorization: "Bearer " + idToken },
          cache: "no-store",
        });
        syncStatus = syncResponse.status;
        if (!syncResponse.ok && syncStatus !== 503) {
          const syncBody = (await syncResponse.json().catch(() => null)) as { message?: string } | null;
          if (syncBody?.message) {
            syncErrorMessage = syncBody.message;
          }
        }
      }
      let hasActiveProfile = false;
      let isSuspended = false;
      let onboardingErrorMessage = "";
      if (db && auth.currentUser?.uid === credential.user.uid) {
        try {
          let profile = await getDoc(doc(db, "users", credential.user.uid));
          if (!profile.exists() && syncStatus === 503 && credential.user.emailVerified) {
            const preGoogleToken = await credential.user.getIdTokenResult();
            if (preGoogleToken.claims.email_verified !== true) {
              await credential.user.getIdToken(true);
            }
            await ensureClientMemberOnboarding(db, credential.user);
            if (auth.currentUser?.uid === credential.user.uid) {
              profile = await getDoc(doc(db, "users", credential.user.uid));
            }
          }
          isSuspended = profile.exists() && profile.data().status === "suspended";
          hasActiveProfile = profile.exists() && profile.data().status === "active";
        } catch (caughtOnboarding) {
          hasActiveProfile = false;
          if (caughtOnboarding instanceof Error && caughtOnboarding.message) {
            onboardingErrorMessage = caughtOnboarding.message;
          }
        }
      }
      if (!hasActiveProfile) {
        if (isNewGoogleAccount && !isSuspended) {
          try { await deleteUser(credential.user); } catch { await signOut(auth); }
        } else {
          await signOut(auth);
        }
        setError(isSuspended
          ? tr("Tài khoản STP đang bị tạm khóa. Vui lòng liên hệ quản trị viên.", "Your STP account is suspended. Contact an administrator.")
          : syncErrorMessage || onboardingErrorMessage || tr("Tài khoản Google này chưa có hồ sơ thành viên STP. Vui lòng đăng ký bằng biểu mẫu trước khi đăng nhập.", "This Google account has no STP member profile. Complete the registration form first." ));
        return;
      }
      const tokenResult = await credential.user.getIdTokenResult(syncStatus !== 503);
      router.push(tokenResult.claims.mustChangePassword === true ? "/settings?forcePasswordChange=1" : "/");
    } catch (caught) {
      const code =
        typeof caught === "object" && caught && "code" in caught
          ? String((caught as { code?: unknown }).code)
          : "";
      if (code === "auth/unauthorized-domain") {
        const host = typeof window !== "undefined" ? window.location.hostname : (isEn ? "your current domain" : "domain hiện tại");
        setError((isEn ? `Domain "${host}" is not authorized in Firebase Console (Authentication → Settings → Authorized domains).` : `Domain "${host}" chưa được cấp quyền trong Firebase Console (Authentication → Settings → Authorized domains).`));
      } else if (code === "auth/popup-blocked") {
        setError(tr("Trình duyệt đang chặn cửa sổ đăng nhập Google. Hãy cho phép popup và thử lại.", "Your browser blocked the Google sign-in popup. Allow popups and try again." ));
      } else if (code === "auth/popup-closed-by-user") {
        setError(tr("Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.", "You closed the Google sign-in window before completing the process." ));
      } else {
        setError(tr("Không thể đăng nhập bằng Google. Hãy thử lại hoặc kiểm tra cửa sổ bật lên.", "Unable to sign in with Google. Try again or check your popup settings." ));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <aside className="auth-aside">
        <Brand />
        <div>
          <div className="hero-kicker">SHARE · TRAIN · PROGRESS</div>
          <h1>{tr("Một nơi để cùng nhau phát triển.", "A place to grow together.")}</h1>
          <p>{tr("Kết nối sinh viên, theo dõi hành trình rèn luyện và khám phá cơ hội mới cùng STP.", "Connect with students, track your progress and discover new opportunities with STP.")}</p>
        </div>
        <small>STP · Student community project</small>
      </aside>
      <section className="auth-form-side">
        <form className="auth-form" onSubmit={submit}>
        <div className="auth-locale-row"><button type="button" className="lang-button" onClick={() => void setLocale(isEn ? "vi" : "en").catch(() => undefined)} aria-label={isEn ? "Switch to Vietnamese" : "Chuyển sang tiếng Anh"}>{isEn ? "EN · Tiếng Việt" : "VI · English"}</button></div>
          <Link href="/" className="text-link auth-back-link">
            <ArrowLeft size={13} aria-hidden="true" />{tr("Về trang chủ", "Back to home")}
          </Link>
          <h2 style={{ marginTop: 22 }}>{tr("Chào mừng trở lại", "Welcome back")}</h2>
          <p>{tr("Đăng nhập để tiếp tục sử dụng STP.", "Sign in to continue using STP.")}</p>
          <div className="field">
            <label htmlFor="login-identifier">
              {usernameLoginAvailable === false ? tr("Gmail", "Email") : tr("Gmail hoặc Username", "Email or username")}
            </label>
            <input
              id="login-identifier"
              type={usernameLoginAvailable === false ? "email" : "text"}
              required
              maxLength={254}
              autoComplete={usernameLoginAvailable === false ? "email" : "username"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={usernameLoginAvailable === false ? "name@gmail.com" : tr("name@gmail.com hoặc tên người dùng", "name@gmail.com or username")}
            />
          </div>
          <div className="field">
            <label htmlFor="login-password">{tr("Mật khẩu", "Password")}</label>
            <div className="password-wrap">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={1}
                maxLength={128}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={tr("Nhập mật khẩu", "Enter your password")}
              />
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
          <div style={{ textAlign: "right", margin: "-3px 0 18px" }}>
            <Link href="/forgot-password" className="text-link">
              {tr("Quên mật khẩu?", "Forgot password?")}
            </Link>
          </div>
          {isUsernameLogin && usernameLoginAvailable !== false && activeTurnstileSiteKey && (
            <div style={{ margin: "0 0 14px" }}>
              <TurnstileWidget
                siteKey={activeTurnstileSiteKey}
                action="login"
                theme={theme === "dark" ? "dark" : "light"}
                resetSignal={turnstileResetSignal}
                onTokenChange={setTurnstileToken}
              />
            </div>
          )}
          {verifiedNotice && !error && (
            <div className="alert success" role="status">
              {tr("Gmail đã được xác minh thành công! Bạn có thể đăng nhập để bắt đầu sử dụng STP.", "Your Gmail is verified! Sign in to continue to STP.")}
            </div>
          )}
          {error && <div className="alert">{error}</div>}
          <button className="btn btn-primary" type="submit" style={{ width: "100%" }} disabled={busy}>
            <LockKeyhole size={15} />
            {busy ? tr("Đang đăng nhập...", "Signing in..." ) : tr("Đăng nhập", "Sign in" )}
          </button>
          <div className="divider-label">{tr("Hoặc", "OR")}</div>
          <button
            type="button"
            className="btn btn-outline"
            style={{ width: "100%" }}
            onClick={loginWithGoogle}
            disabled={busy}
          >
            {tr("Đăng nhập bằng Google", "Continue with Google")}
          </button>
          <div className="divider-label">{tr("Chưa có tài khoản?", "Don't have an account?")}</div>
          <Link href="/register" className="btn btn-outline" style={{ width: "100%" }}>
            {tr("Tạo tài khoản STP", "Create an STP account")}
          </Link>
        </form>
      </section>
    </div>
  );
}
