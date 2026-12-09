"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import {
  signInWithEmailAndPassword,
  signInWithCustomToken,
  signInWithPopup,
  getAdditionalUserInfo,
  deleteUser,
  sendEmailVerification,
  signOut,
} from "firebase/auth";
import { ArrowLeft, Eye, EyeOff, LockKeyhole } from "lucide-react";
import { auth, db, googleProvider } from "@/lib/firebase/client";
import { doc, getDoc } from "firebase/firestore";
import { Brand } from "@/components/brand";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!auth) {
      setError("Firebase chưa được cấu hình. Hãy kiểm tra kết nối Firebase.");
      return;
    }
    setBusy(true);
    try {
      const identifier = email.trim().toLowerCase();
      const credential = identifier.includes("@")
        ? await signInWithEmailAndPassword(auth, identifier, password)
        : await (async () => {
            const response = await fetch("/api/auth/username-login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ username: identifier, password }),
            });
            const data = (await response.json()) as { customToken?: string; message?: string };
            if (!response.ok || typeof data.customToken !== "string" || !data.customToken) {
              throw new Error(data.message || "Thông tin đăng nhập không chính xác.");
            }
            return signInWithCustomToken(auth, data.customToken);
          })();
      await credential.user.reload();
      if (!credential.user.emailVerified) {
        await sendEmailVerification(credential.user);
        await signOut(auth);
        setError("Email chưa được xác minh. STP đã gửi lại email xác minh cho bạn.");
        return;
      }
      if (!db) {
        await signOut(auth);
        setError("Không thể kiểm tra hồ sơ thành viên. Vui lòng thử lại sau.");
        return;
      }
      try {
        const idToken = await credential.user.getIdToken();
        await fetch("/api/account/sync", {
          method: "POST",
          headers: { Authorization: `Bearer ${idToken}` },
          cache: "no-store",
        });
        const profileSnap = await getDoc(doc(db, "users", credential.user.uid));
        if (!profileSnap.exists() || profileSnap.data().status !== "active") {
          await signOut(auth);
          setError(profileSnap.exists() && profileSnap.data().status === "suspended"
            ? "Tài khoản STP đang bị tạm khóa. Vui lòng liên hệ quản trị viên."
            : "Tài khoản chưa hoàn tất đăng ký hoặc chưa được kích hoạt. Vui lòng liên hệ quản trị viên.");
          return;
        }
      } catch {
        await signOut(auth);
        setError("Không thể xác minh trạng thái tài khoản. Hãy kiểm tra kết nối và thử lại.");
        return;
      }
      const tokenResult = await credential.user.getIdTokenResult(true);
      router.push(tokenResult.claims.mustChangePassword === true ? "/settings?forcePasswordChange=1" : "/");
    } catch (caught) {
      const code =
        typeof caught === "object" && caught && "code" in caught
          ? String((caught as { code?: unknown }).code)
          : "";
      if (code === "auth/operation-not-allowed") {
        setError("Đăng nhập bằng Email/Mật khẩu chưa được bật trên Firebase Authentication. Hãy dùng Google bên dưới.");
      } else if (code.startsWith("auth/")) {
        setError("Gmail hoặc mật khẩu không chính xác, hoặc tài khoản chưa tồn tại.");
      } else {
        setError(caught instanceof Error ? caught.message : "Gmail hoặc mật khẩu không chính xác, hoặc tài khoản chưa tồn tại.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function loginWithGoogle() {
    setError("");
    if (!auth) {
      setError("Firebase chưa được cấu hình.");
      return;
    }
    setBusy(true);
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      const isNewGoogleAccount = getAdditionalUserInfo(credential)?.isNewUser === true;
      const idToken = await credential.user.getIdToken();
      await fetch("/api/account/sync", {
        method: "POST",
        headers: { Authorization: "Bearer " + idToken },
        cache: "no-store",
      });
      let hasActiveProfile = false;
      if (db) {
        try {
          const profile = await getDoc(doc(db, "users", credential.user.uid));
          hasActiveProfile = profile.exists() && profile.data().status === "active";
        } catch {
          hasActiveProfile = false;
        }
      }
      if (!hasActiveProfile) {
        if (isNewGoogleAccount) {
          try { await deleteUser(credential.user); } catch { await signOut(auth); }
        } else {
          await signOut(auth);
        }
        setError("Tài khoản Google này chưa có hồ sơ thành viên STP. Vui lòng đăng ký bằng biểu mẫu trước khi đăng nhập.");
        return;
      }
      const tokenResult = await credential.user.getIdTokenResult(true);
      router.push(tokenResult.claims.mustChangePassword === true ? "/settings?forcePasswordChange=1" : "/");
    } catch (caught) {
      const code =
        typeof caught === "object" && caught && "code" in caught
          ? String((caught as { code?: unknown }).code)
          : "";
      if (code === "auth/unauthorized-domain") {
        const host = typeof window !== "undefined" ? window.location.hostname : "domain hiện tại";
        setError(`Domain "${host}" chưa được cấp quyền trong Firebase Console (Authentication → Settings → Authorized domains).`);
      } else if (code === "auth/popup-blocked") {
        setError("Trình duyệt đang chặn cửa sổ đăng nhập Google. Hãy cho phép popup và thử lại.");
      } else if (code === "auth/popup-closed-by-user") {
        setError("Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.");
      } else {
        setError("Không thể đăng nhập bằng Google. Hãy thử lại hoặc kiểm tra cửa sổ bật lên.");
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
          <h1>Một nơi để cùng nhau phát triển.</h1>
          <p>Kết nối sinh viên, theo dõi hành trình rèn luyện và khám phá cơ hội mới cùng STP.</p>
        </div>
        <small>STP · Student community project</small>
      </aside>
      <section className="auth-form-side">
        <form className="auth-form" onSubmit={submit}>
          <Link href="/" className="text-link">
            <ArrowLeft size={13} style={{ verticalAlign: "middle" }} /> Về trang chủ
          </Link>
          <h2 style={{ marginTop: 22 }}>Chào mừng trở lại</h2>
          <p>Đăng nhập để tiếp tục sử dụng STP.</p>
          <div className="field">
            <label htmlFor="login-identifier">Gmail hoặc Username</label>
            <input
              id="login-identifier"
              type="text"
              required
              maxLength={254}
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com hoặc tên người dùng"
            />
          </div>
          <div className="field">
            <label htmlFor="login-password">Mật khẩu</label>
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
                placeholder="Nhập mật khẩu"
              />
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
          <div style={{ textAlign: "right", margin: "-3px 0 18px" }}>
            <Link href="/forgot-password" className="text-link">
              Quên mật khẩu?
            </Link>
          </div>
          {error && <div className="alert">{error}</div>}
          <button className="btn btn-primary" type="submit" style={{ width: "100%" }} disabled={busy}>
            <LockKeyhole size={15} />
            {busy ? "Đang đăng nhập..." : "Đăng nhập"}
          </button>
          <div className="divider-label">Hoặc</div>
          <button
            type="button"
            className="btn btn-outline"
            style={{ width: "100%" }}
            onClick={loginWithGoogle}
            disabled={busy}
          >
            Đăng nhập bằng Google
          </button>
          <div className="divider-label">Chưa có tài khoản?</div>
          <Link href="/register" className="btn btn-outline" style={{ width: "100%" }}>
            Tạo tài khoản STP
          </Link>
        </form>
      </section>
    </div>
  );
}
