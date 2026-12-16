import fs from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const required = ["FIREBASE_SERVICE_ACCOUNT_JSON", "IDENTIFIER_HASH_SECRET", "ADMIN_EMAIL", "ADMIN_PASSWORD"];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Thiếu biến môi trường ${name}.`);
}

if (process.env.IDENTIFIER_HASH_SECRET.length < 32) throw new Error("IDENTIFIER_HASH_SECRET cần ít nhất 32 ký tự ngẫu nhiên và phải giữ ổn định lâu dài.");

let appletDatabaseId = "";
try {
  const cfg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "firebase-applet-config.json"), "utf8"));
  appletDatabaseId = cfg.firestoreDatabaseId || "";
} catch {
  appletDatabaseId = "";
}
const databaseId = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || appletDatabaseId;

const bootstrapStartedAt = Date.now();
const username = (process.env.ADMIN_USERNAME || "").trim().toLowerCase();
const email = process.env.ADMIN_EMAIL.trim().toLowerCase();
const emailIdentity = email.endsWith("@gmail.com")
  ? `${email.split("@")[0].split("+")[0].replace(/\./g, "")}@gmail.com`
  : email;
const password = process.env.ADMIN_PASSWORD;
if (!/^[a-z0-9_.]{3,20}$/.test(username)) throw new Error("ADMIN_USERNAME cần được đặt riêng trong .env.local và có 3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới.");
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("ADMIN_EMAIL phải là địa chỉ email hợp lệ và có thể nhận thư xác minh.");
if (password.length < 6 || password.length > 128) throw new Error("ADMIN_PASSWORD cần từ 6 đến 128 ký tự. Mật khẩu khởi tạo sẽ bị yêu cầu đổi sau lần đăng nhập đầu tiên.");

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
  throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON thiếu project_id, client_email hoặc private_key.");
}
const app = getApps()[0] || initializeApp({ credential: cert({
  projectId: serviceAccount.project_id,
  clientEmail: serviceAccount.client_email,
  privateKey: String(serviceAccount.private_key).replace(/\\n/g, "\n")
}) });
const auth = getAuth(app);
const db = databaseId && databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app);
const hash = value => createHmac("sha256", process.env.IDENTIFIER_HASH_SECRET).update(value).digest("hex");
let user;
let created = false;

try {
  user = await auth.getUserByEmail(email);
  const role = user.customClaims?.role;
  if (role !== "admin" && role !== "super_admin") {
    throw new Error("Email này đã thuộc một tài khoản không phải admin. Dừng để tránh tự ý nâng quyền tài khoản hiện có.");
  }
  throw new Error("Tài khoản quản trị đã tồn tại. Bootstrap chỉ chạy một lần và sẽ không tự đặt lại mật khẩu admin. Nếu cần khôi phục quyền truy cập, hãy thực hiện quy trình đặt lại mật khẩu an toàn trong Firebase Console.");
} catch (error) {
  if (error?.code !== "auth/user-not-found") throw error;
  user = await auth.createUser({ email, password, displayName: "STP Administrator", emailVerified: false, disabled: false });
  created = true;
}

const usernameRef = db.collection("usernameClaims").doc(hash(username));
const emailRef = db.collection("emailClaims").doc(hash(emailIdentity));
try {
  await db.runTransaction(async transaction => {
    const [usernameClaim, emailClaim] = await Promise.all([transaction.get(usernameRef), transaction.get(emailRef)]);
    if (usernameClaim.exists && usernameClaim.get("uid") !== user.uid) throw new Error(`Username ${username} đã được sử dụng bởi tài khoản khác.`);
    if (emailClaim.exists && emailClaim.get("uid") !== user.uid) throw new Error("Email admin đã được liên kết với tài khoản khác.");

    transaction.set(usernameRef, { uid: user.uid, createdAt: FieldValue.serverTimestamp() });
    transaction.set(emailRef, { uid: user.uid, createdAt: FieldValue.serverTimestamp() });
    transaction.set(db.collection("admins").doc(user.uid), {
      role: "super_admin",
      grantedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    transaction.set(db.collection("users").doc(user.uid), {
      fullName: "STP Administrator",
      username,
      role: "super_admin",
      status: user.emailVerified ? "active" : "pending_email",
      bio: "Quản trị viên hệ thống STP.",
      receivedLikesCount: 0,
      profileVisibility: "members",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      ...(user.emailVerified ? { emailVerifiedAt: FieldValue.serverTimestamp() } : {}),
      preferences: {
        theme: "light",
        locale: "vi",
        emailNotifications: true,
        drlReminders: true,
        notifyLikes: true,
        notifyComments: true,
        notifyFollows: true,
        notifyAnnouncements: true,
        reducedMotion: false,
        compactMode: false,
        fontScale: "normal",
      }
    }, { merge: true });
    transaction.set(db.collection("privateUsers").doc(user.uid), {
      email,
      studentId: "EXT-ADMIN",
      accountType: "administrator",
      verificationStatus: user.emailVerified ? "email_verified" : "pending_email",
      termsVersion: "2026-12-08",
      termsAcceptedAt: FieldValue.serverTimestamp(),
      ...(user.emailVerified ? { emailVerifiedAt: FieldValue.serverTimestamp() } : {}),
    }, { merge: true });
  });

  const claims = { ...(user.customClaims || {}), role: "super_admin", mustChangePassword: true, mustChangePasswordAt: bootstrapStartedAt };
  await auth.setCustomUserClaims(user.uid, claims);
  console.log(`Admin STP đã sẵn sàng. Username: ${username}`);
  console.log(`Email đăng nhập: ${email}`);
  console.log(`Email xác minh: ${user.emailVerified ? "đã xác minh" : "chưa xác minh — lần đăng nhập đầu tiên sẽ gửi email xác minh"}`);
  console.log("Bắt buộc đổi mật khẩu ngay sau lần đăng nhập đầu tiên.");
  console.log("Sau khi bootstrap, xóa ADMIN_PASSWORD khỏi môi trường và không commit file .env.local.");
} catch (error) {
  if (created) {
    try {
      await db.runTransaction(async transaction => {
        const refs = [usernameRef, emailRef, db.collection("users").doc(user.uid), db.collection("privateUsers").doc(user.uid)];
        const snapshots = await Promise.all(refs.map(ref => transaction.get(ref)));
        snapshots.forEach((snapshot, index) => {
          if (snapshot.exists && (index >= 2 || snapshot.get("uid") === user.uid)) transaction.delete(refs[index]);
        });
      });
    } catch { /* best effort Firestore rollback */ }
    try { await auth.deleteUser(user.uid); } catch { /* best effort Auth rollback */ }
  }
  throw error;
}
