"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { UserRound } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { useApp } from "@/components/providers/app-provider";

export default function ProfileIndexPage() {
  const router = useRouter();
  const { user, authLoading, memberId } = useApp();

  useEffect(() => {
    if (!authLoading && user && memberId) {
      router.replace(`/profile/${memberId}`);
    }
  }, [authLoading, user, memberId, router]);

  return (
    <>
      <PageHeading eyebrow="YOUR SPACE" title="Trang cá nhân" description="Đang chuyển tới hồ sơ thành viên STP của bạn." />
      <section className="card card-pad" style={{ textAlign: "center", padding: 38 }}>
        <div className="empty-icon" style={{ margin: "0 auto 12px" }}><UserRound size={22} /></div>
        <strong>Đang tải hồ sơ...</strong>
        <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
          {user && !user.emailVerified
            ? "Hãy xác minh email để kích hoạt mã thành viên 6 số và trang cá nhân."
            : "Hệ thống đang chuẩn bị mã thành viên 6 số cho tài khoản của bạn."}
        </p>
      </section>
    </>
  );
}
