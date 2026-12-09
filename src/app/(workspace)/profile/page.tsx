"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PageHeading } from "@/components/ui/page-heading";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { useApp } from "@/components/providers/app-provider";

export default function ProfileIndexPage() {
  const router = useRouter();
  const { user, authLoading, memberId, locale } = useApp();
  const isEn = locale === "en";

  useEffect(() => {
    if (!authLoading && user && memberId) {
      router.replace(`/profile/${memberId}`);
    }
  }, [authLoading, user, memberId, router]);

  return (
    <>
      <PageHeading eyebrow="YOUR SPACE" title={isEn ? "Your profile" : "Trang cá nhân"} description={isEn ? "Opening your STP member profile." : "Đang chuyển tới hồ sơ thành viên STP của bạn."} />
      {user && !user.emailVerified ? <section className="card card-pad" role="status"><strong>{isEn ? "Email verification required" : "Cần xác minh email"}</strong><p className="muted">{isEn ? "Verify your email to activate your six-digit member ID and profile." : "Hãy xác minh email để kích hoạt mã thành viên 6 số và trang cá nhân."}</p></section> : <LoadingSkeleton rows={4} label={isEn ? "Loading your profile" : "Đang tải hồ sơ của bạn"}/> }
    </>
  );
}
