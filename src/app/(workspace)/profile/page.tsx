"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserRound } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { ensureVerifiedMemberActor } from "@/lib/firebase/onboarding";

export default function ProfileIndexPage() {
  const router = useRouter();
  const { user, authLoading, accountReady, accountStatus, memberId, locale } = useApp();
  const isEn = locale === "en";
  const [recoveryError, setRecoveryError] = useState("");
  const [retrying, setRetrying] = useState(false);

  const resolveOwnProfile = useCallback(async () => {
    if (!user || !user.emailVerified || !db || accountStatus === "suspended") return;
    setRetrying(true);
    setRecoveryError("");
    try {
      const actor = await ensureVerifiedMemberActor(db, user, isEn);
      router.replace(`/profile/${actor.memberId}`);
    } catch (err) {
      setRecoveryError(
        err instanceof Error && err.message
          ? err.message
          : (isEn ? "Could not activate your member profile. Please try again." : "Không thể kích hoạt hồ sơ thành viên. Vui lòng thử lại."),
      );
    } finally {
      setRetrying(false);
    }
  }, [user, isEn, router, accountStatus]);

  useEffect(() => {
    if (authLoading || !user || accountStatus === "suspended") return;
    if (memberId) {
      router.replace(`/profile/${memberId}`);
      return;
    }
    if (accountReady && user.emailVerified && db && !recoveryError && !retrying) {
      Promise.resolve().then(() => {
        void resolveOwnProfile();
      });
    }
  }, [authLoading, accountReady, accountStatus, user, memberId, router, recoveryError, retrying, resolveOwnProfile]);

  return (
    <>
      <PageHeading eyebrow="YOUR SPACE" title={isEn ? "Your profile" : "Trang cá nhân"} description={isEn ? "Opening your STP member profile." : "Đang chuyển tới hồ sơ thành viên STP của bạn."} />
      {!authLoading && !user ? (
        <section className="card card-pad">
          <EmptyState icon={UserRound} title={isEn ? "Sign in required" : "Cần đăng nhập"} description={isEn ? "Sign in to view your STP member profile." : "Đăng nhập để mở trang cá nhân thành viên STP."} />
          <div className="profile-center-action">
            <Link href="/login" className="btn btn-primary">{isEn ? "Sign in" : "Đăng nhập"}</Link>
          </div>
        </section>
      ) : user && !user.emailVerified ? (
        <section className="card card-pad" role="status">
          <strong>{isEn ? "Email verification required" : "Cần xác minh email"}</strong>
          <p className="muted">{isEn ? "Verify your email to activate your six-digit member ID and profile." : "Hãy xác minh email để kích hoạt mã thành viên 6 số và trang cá nhân."}</p>
        </section>
      ) : recoveryError ? (
        <ErrorState
          title={isEn ? "Profile activation delayed" : "Không thể mở hồ sơ thành viên"}
          description={recoveryError}
          retry={() => void resolveOwnProfile()}
          retryLabel={isEn ? "Try again" : "Thử lại"}
        />
      ) : (
        <LoadingSkeleton rows={4} label={isEn ? "Loading your profile" : "Đang tải hồ sơ của bạn"} />
      )}
    </>
  );
}
