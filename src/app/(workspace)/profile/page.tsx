"use client";

import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { Award, CalendarDays, Mail, ShieldCheck, UserRound } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { initials, formatDate } from "@/lib/utils";
import Link from "next/link";

type Profile = { fullName?: string; username?: string; studentIdMasked?: string; createdAt?: unknown; status?: string; bio?: string };

export default function ProfilePage() {
  const { user } = useApp();
  const [profile, setProfile] = useState<Profile>({});

  useEffect(() => {
    let active = true;
    async function load() {
      if (!user || !user.emailVerified || !db) return;
      try {
        const snap = await getDoc(doc(db, "users", user.uid));
        if (active && snap.exists()) setProfile(snap.data() as Profile);
      } catch (err) {
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [user]);

  return <>
    <PageHeading eyebrow="YOUR SPACE" title="Trang cá nhân" description="Quản lý hồ sơ và xem thông tin thành viên STP." />
    <section className="card card-pad">
      <div className="profile-head">
        <div className="profile-avatar">{initials(user?.displayName || profile.fullName)}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="section-title">{profile.fullName || user?.displayName || "Khách STP"}</h2>
          <p className="muted" style={{ margin: "4px 0", fontSize: 12 }}>@{profile.username || "username"}</p>
          <span className="badge badge-blue">{user?.emailVerified ? "Email đã xác minh" : "Tài khoản STP"}</span>
        </div>
        <Link href="/settings" className="btn btn-outline">Cài đặt tài khoản</Link>
      </div>
      <div className="grid three-col" style={{ marginTop: 26 }}>
        <div className="item-card" style={{ background: "var(--surface-2)", borderRadius: 14 }}><span className="muted"><Mail size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />Gmail</span><strong style={{ display: "block", marginTop: 7, wordBreak: "break-word" }}>{user?.email || "Chưa đăng nhập"}</strong></div>
        <div className="item-card" style={{ background: "var(--surface-2)", borderRadius: 14 }}><span className="muted"><UserRound size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />Mã sinh viên</span><strong style={{ display: "block", marginTop: 7 }}>{profile.studentIdMasked || "Được bảo vệ"}</strong></div>
        <div className="item-card" style={{ background: "var(--surface-2)", borderRadius: 14 }}><span className="muted"><CalendarDays size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />Ngày tham gia</span><strong style={{ display: "block", marginTop: 7 }}>{formatDate(profile.createdAt)}</strong></div>
      </div>
      <div style={{ marginTop: 22 }}><h3 className="section-title">Giới thiệu</h3><p className="muted">{profile.bio || "Bạn chưa thêm phần giới thiệu. Hãy cập nhật hồ sơ để các thành viên khác hiểu thêm về bạn."}</p></div>
    </section>
    <div className="grid two-col" style={{ marginTop: 18 }}>
      <section className="card card-pad"><div className="panel-head"><h2 className="section-title">Huy hiệu</h2><Award size={19} color="var(--blue)" /></div><div className="empty-state"><div className="empty-icon"><Award size={22} /></div><strong>Hành trình đang bắt đầu</strong><span>Huy hiệu sẽ được mở khóa khi bạn tham gia và đóng góp cho STP.</span></div></section>
      <section className="card card-pad"><div className="panel-head"><h2 className="section-title">Trạng thái tài khoản</h2><ShieldCheck size={19} color="#159b62" /></div><p className="muted" style={{ fontSize: 12 }}>Email xác minh: <strong style={{ color: "var(--ink)" }}>{user?.emailVerified ? "Đã xác minh" : "Chưa xác minh"}</strong></p><p className="muted" style={{ fontSize: 12 }}>Khi email đã xác minh, hồ sơ có thể được đối chiếu thêm với mã sinh viên thông qua quy trình được STP phê duyệt.</p></section>
    </div>
  </>;
}
