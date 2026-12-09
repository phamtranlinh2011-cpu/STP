"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { updateProfile } from "firebase/auth";
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where, writeBatch } from "firebase/firestore";
import { Award, CalendarDays, Check, Eye, Hash, Mail, PencilLine, ShieldCheck, UserRound, X } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate, initials } from "@/lib/utils";

type PublicProfile = {
  memberId: string;
  uid: string;
  fullName: string;
  username: string;
  bio: string;
  role: string;
  emailVerified: boolean;
  createdAt?: unknown;
};

type PrivateSummary = {
  studentIdMasked?: string;
};

export default function MemberProfilePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, memberId: ownMemberId } = useApp();
  const rawId = typeof params?.id === "string" ? params.id.trim() : "";
  const isValidFormat = /^[0-9]{6}$/.test(rawId) && rawId !== "000000";

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<PrivateSummary>({});
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editFullName, setEditFullName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [lookupId, setLookupId] = useState("");
  const [saving, setSaving] = useState(false);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      if (!isValidFormat || !db || !user?.emailVerified) {
        if (active) {
          setNotFound(!isValidFormat);
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      setNotFound(false);
      setFeedback(null);

      try {
        const snap = await getDoc(doc(db, "publicProfiles", rawId));
        if (!active) return;

        if (!snap.exists()) {
          setProfile(null);
          setNotFound(true);
          setLoading(false);
          return;
        }

        const data = snap.data() as PublicProfile;
        setProfile(data);
        setEditFullName(data.fullName || "");
        setEditBio(data.bio || "");

        if (data.uid === user.uid) {
          try {
            const userSnap = await getDoc(doc(db, "users", user.uid));
            if (active && userSnap.exists()) {
              setPrivateInfo(userSnap.data() as PrivateSummary);
            }
          } catch (err) {
            if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
              handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
            }
          }
        } else {
          setPrivateInfo({});
        }
      } catch (err) {
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.GET, `publicProfiles/${rawId}`);
        }
        if (active) setNotFound(true);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProfile();
    return () => { active = false; };
  }, [isValidFormat, rawId, user]);

  const isOwnProfile = Boolean(user && profile && profile.uid === user.uid);

  useEffect(() => {
    let active = true;
    async function loadFollowState() {
      if (!db || !user || !profile || user.uid === profile.uid) {
        if (active) setIsFollowing(false);
        return;
      }
      try {
        const snap = await getDocs(query(collection(db, "follows"), where("followerUid", "==", user.uid)));
        if (active) setIsFollowing(snap.docs.some((item) => item.data().followingUid === profile.uid));
      } catch {
        if (active) setIsFollowing(false);
      }
    }
    void loadFollowState();
    return () => { active = false; };
  }, [user, profile]);

  async function toggleFollow() {
    if (!db || !user || !profile || isOwnProfile || followBusy) return;
    setFollowBusy(true);
    try {
      const followId = `${user.uid}_${profile.uid}`;
      const followRef = doc(db, "follows", followId);
      if (isFollowing) {
        await deleteDoc(followRef);
        setIsFollowing(false);
      } else {
        await setDoc(followRef, { followerUid: user.uid, followingUid: profile.uid, createdAt: serverTimestamp() });
        setIsFollowing(true);
      }
    } catch {
      setFeedback({ type: "error", text: "Không thể cập nhật trạng thái theo dõi. Hãy thử lại." });
    } finally {
      setFollowBusy(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwnProfile || !user || !db || !profile) return;

    const cleanName = editFullName.trim().replace(/\s+/g, " ").slice(0, 60);
    const cleanBio = editBio.trim().slice(0, 500);
    if (cleanName.length < 1) {
      setFeedback({ type: "error", text: "Họ tên không được để trống." });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.update(doc(db, "publicProfiles", profile.memberId), {
        fullName: cleanName,
        bio: cleanBio,
        updatedAt: now,
      });
      batch.update(doc(db, "users", user.uid), {
        fullName: cleanName,
        bio: cleanBio,
        updatedAt: now,
      });
      await batch.commit();

      try {
        await updateProfile(user, { displayName: cleanName });
      } catch {
        // Non-blocking Auth displayName sync.
      }

      setProfile({ ...profile, fullName: cleanName, bio: cleanBio });
      setEditing(false);
      setFeedback({ type: "success", text: "Đã cập nhật hồ sơ thành công." });
    } catch (err) {
      setFeedback({ type: "error", text: "Không thể lưu thay đổi hồ sơ. Vui lòng thử lại." });
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        handleFirestoreError(err, OperationType.UPDATE, `publicProfiles/${profile.memberId}`);
      }
    } finally {
      setSaving(false);
    }
  }

  function handleLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = lookupId.replace(/\D/g, "").slice(0, 6);
    if (!cleaned) return;
    const padded = cleaned.padStart(6, "0");
    if (padded === "000000") return;
    setLookupId("");
    router.push(`/profile/${padded}`);
  }

  return (
    <>
      <PageHeading
        eyebrow={isOwnProfile ? "YOUR SPACE" : "MEMBER PROFILE"}
        title={isOwnProfile ? "Trang cá nhân" : `Hồ sơ thành viên #${rawId}`}
        description={
          isOwnProfile
            ? "Quản lý hồ sơ cá nhân và mã thành viên STP của bạn."
            : "Xem thông tin công khai của thành viên STP. Chỉ chủ tài khoản mới có quyền chỉnh sửa."
        }
        action={
          <form onSubmit={handleLookup} style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              className="search-input"
              style={{ width: 165, padding: "9px 12px" }}
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="Tìm ID (vd: 000001)"
              inputMode="numeric"
              maxLength={6}
            />
            <button type="submit" className="btn btn-outline">Xem</button>
          </form>
        }
      />

      {loading ? (
        <div className="card card-pad">Đang tải hồ sơ thành viên...</div>
      ) : user && !user.emailVerified ? (
        <section className="card">
          <EmptyState
            icon={Mail}
            title="Email chưa được xác minh"
            description="Vui lòng xác minh địa chỉ Gmail của bạn để xem hồ sơ thành viên và nhận mã ID 6 số."
          />
        </section>
      ) : notFound || !profile ? (
        <section className="card">
          <EmptyState
            icon={UserRound}
            title="Không tìm thấy hồ sơ thành viên"
            description={`Không tồn tại thành viên với mã ID #${rawId || "—"}.`}
          />
          {ownMemberId && (
            <div style={{ textAlign: "center", paddingBottom: 28 }}>
              <Link href={`/profile/${ownMemberId}`} className="btn btn-primary">
                Về hồ sơ của tôi (#{ownMemberId})
              </Link>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="card card-pad">
            <div className="profile-head">
              <div className="profile-avatar">{initials(profile.fullName)}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h2 className="section-title">{profile.fullName}</h2>
                  <span className="badge badge-blue"><Hash size={11} />{profile.memberId}</span>
                </div>
                <p className="muted" style={{ margin: "4px 0", fontSize: 12 }}>@{profile.username}</p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                  <span className="badge badge-green">
                    {profile.emailVerified ? "Email đã xác minh" : "Tài khoản STP"}
                  </span>
                  {!isOwnProfile && (
                    <span className="badge">
                      <Eye size={11} /> Chỉ xem
                    </span>
                  )}
                </div>
              </div>

              {!isOwnProfile && user && (
                <button type="button" className={isFollowing ? "btn btn-outline" : "btn btn-primary"} disabled={followBusy} onClick={() => void toggleFollow()}>
                  {followBusy ? "Đang cập nhật..." : isFollowing ? "Đang theo dõi" : "Theo dõi"}
                </button>
              )}

              {isOwnProfile && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setEditFullName(profile.fullName);
                      setEditBio(profile.bio || "");
                      setEditing((prev) => !prev);
                      setFeedback(null);
                    }}
                  >
                    <PencilLine size={14} />{editing ? "Đóng chỉnh sửa" : "Chỉnh sửa hồ sơ"}
                  </button>
                  <Link href="/settings" className="btn btn-outline">Cài đặt tài khoản</Link>
                </div>
              )}
            </div>

            {feedback && (
              <div className={`alert ${feedback.type === "success" ? "success" : ""}`} style={{ marginTop: 18 }}>
                {feedback.text}
              </div>
            )}

            {isOwnProfile && editing && (
              <form onSubmit={saveProfile} style={{ marginTop: 22, paddingTop: 18, borderTop: "1px solid var(--line)" }}>
                <div className="field">
                  <label htmlFor="edit-fullname">Họ và tên hiển thị</label>
                  <input
                    id="edit-fullname"
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    required
                    minLength={1}
                    maxLength={60}
                  />
                </div>
                <div className="field">
                  <label htmlFor="edit-bio">Giới thiệu</label>
                  <textarea
                    id="edit-bio"
                    rows={3}
                    maxLength={500}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    placeholder="Viết vài dòng giới thiệu về bản thân..."
                  />
                </div>
                <div className="toolbar">
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    <Check size={14} />{saving ? "Đang lưu..." : "Lưu thay đổi"}
                  </button>
                  <button type="button" className="btn btn-outline" onClick={() => setEditing(false)}>
                    <X size={14} />Hủy
                  </button>
                </div>
              </form>
            )}

            <div className="grid three-col" style={{ marginTop: 26 }}>
              <div className="item-card" style={{ background: "var(--surface-2)", borderRadius: 14 }}>
                <span className="muted"><Hash size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />Mã thành viên</span>
                <strong style={{ display: "block", marginTop: 7 }}>#{profile.memberId}</strong>
              </div>
              {isOwnProfile ? (
                <div className="item-card" style={{ background: "var(--surface-2)", borderRadius: 14 }}>
                  <span className="muted"><Mail size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />Gmail</span>
                  <strong style={{ display: "block", marginTop: 7, wordBreak: "break-word" }}>{user?.email || "—"}</strong>
                </div>
              ) : (
                <div className="item-card" style={{ background: "var(--surface-2)", borderRadius: 14 }}>
                  <span className="muted"><UserRound size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />Vai trò</span>
                  <strong style={{ display: "block", marginTop: 7 }}>{profile.role === "super_admin" || profile.role === "admin" ? "Quản trị viên" : "Thành viên STP"}</strong>
                </div>
              )}
              <div className="item-card" style={{ background: "var(--surface-2)", borderRadius: 14 }}>
                <span className="muted"><CalendarDays size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />Ngày tham gia</span>
                <strong style={{ display: "block", marginTop: 7 }}>{formatDate(profile.createdAt)}</strong>
              </div>
            </div>

            {isOwnProfile && privateInfo.studentIdMasked && (
              <div style={{ marginTop: 14 }}>
                <span className="muted" style={{ fontSize: 12 }}>Mã sinh viên (riêng tư): <strong>{privateInfo.studentIdMasked}</strong></span>
              </div>
            )}

            <div style={{ marginTop: 22 }}>
              <h3 className="section-title">Giới thiệu</h3>
              <p className="muted" style={{ whiteSpace: "pre-wrap" }}>
                {profile.bio || (isOwnProfile ? "Bạn chưa thêm phần giới thiệu. Hãy cập nhật hồ sơ để các thành viên khác hiểu thêm về bạn." : "Thành viên chưa thêm phần giới thiệu.")}
              </p>
            </div>
          </section>

          <div className="grid two-col" style={{ marginTop: 18 }}>
            <section className="card card-pad">
              <div className="panel-head"><h2 className="section-title">Huy hiệu</h2><Award size={19} color="var(--blue)" /></div>
              <div className="empty-state">
                <div className="empty-icon"><Award size={22} /></div>
                <strong>Hành trình đang bắt đầu</strong>
                <span>Huy hiệu sẽ được mở khóa khi đóng góp cho cộng đồng STP.</span>
              </div>
            </section>
            <section className="card card-pad">
              <div className="panel-head"><h2 className="section-title">Trạng thái tài khoản</h2><ShieldCheck size={19} color="#159b62" /></div>
              <p className="muted" style={{ fontSize: 12 }}>
                Email xác minh: <strong style={{ color: "var(--ink)" }}>{profile.emailVerified ? "Đã xác minh" : "Chưa xác minh"}</strong>
              </p>
              <p className="muted" style={{ fontSize: 12 }}>
                {isOwnProfile
                  ? `Liên kết chia sẻ hồ sơ của bạn là /profile/${profile.memberId}. Mọi thành viên khác có thể xem nhưng không thể chỉnh sửa.`
                  : "Bạn đang xem hồ sơ công khai của thành viên khác ở chế độ chỉ đọc."}
              </p>
            </section>
          </div>
        </>
      )}
    </>
  );
}
