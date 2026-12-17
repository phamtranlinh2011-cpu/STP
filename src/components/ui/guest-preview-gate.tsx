"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { LockKeyhole, LogIn, Sparkles, UserPlus } from "lucide-react";

export const GUEST_PREVIEW_LIMIT = 2;

export type GuestPreviewSection =
  | "opportunities"
  | "materials"
  | "tools"
  | "news"
  | "forum";

const SECTION_COPY: Record<
  GuestPreviewSection,
  {
    nounVi: string;
    nounEn: string;
    bannerVi: string;
    bannerEn: string;
    gateTitleVi: string;
    gateTitleEn: string;
    gateDescVi: string;
    gateDescEn: string;
  }
> = {
  opportunities: {
    nounVi: "cơ hội",
    nounEn: "opportunities",
    bannerVi: "Bạn đang xem trước 2 cơ hội nổi bật. Đăng nhập hoặc đăng ký để xem toàn bộ, lọc danh mục và lưu bài.",
    bannerEn: "You are previewing 2 featured opportunities. Sign in or create an account to browse all listings, filter categories and bookmark.",
    gateTitleVi: "Đăng nhập để xem toàn bộ cơ hội",
    gateTitleEn: "Sign in to view all opportunities",
    gateDescVi: "Còn nhiều cơ hội việc làm, học bổng, cuộc thi và thực tập đã kiểm duyệt đang chờ bạn.",
    gateDescEn: "More verified jobs, scholarships, competitions and internships are ready once you sign in.",
  },
  materials: {
    nounVi: "tài liệu",
    nounEn: "materials",
    bannerVi: "Bạn đang xem trước 2 tài liệu nổi bật. Đăng nhập hoặc đăng ký để tìm kiếm, lưu và đóng góp tài liệu.",
    bannerEn: "You are previewing 2 featured materials. Sign in or create an account to search, bookmark and contribute resources.",
    gateTitleVi: "Đăng nhập để mở khóa kho tài liệu",
    gateTitleEn: "Sign in to unlock the material library",
    gateDescVi: "Truy cập đầy đủ giáo trình, đề cương ôn tập, slide môn học và tính năng tìm kiếm cho thành viên STP.",
    gateDescEn: "Access all approved textbooks, revision outlines, course slides and member search features.",
  },
  tools: {
    nounVi: "công cụ",
    nounEn: "tools",
    bannerVi: "Bạn đang xem trước 2 công cụ hỗ trợ sinh viên. Đăng nhập hoặc đăng ký để xem đầy đủ danh sách và lưu công cụ.",
    bannerEn: "You are previewing 2 student tools. Sign in or create an account to browse the full toolkit and save favorites.",
    gateTitleVi: "Đăng nhập để xem toàn bộ công cụ",
    gateTitleEn: "Sign in to explore all student tools",
    gateDescVi: "Mở khóa đầy đủ bộ công cụ học tập, lập trình, thiết kế, AI và quản lý năng suất dành cho sinh viên.",
    gateDescEn: "Unlock the full collection of study, coding, design, AI and productivity tools curated for students.",
  },
  news: {
    nounVi: "tin tức",
    nounEn: "news items",
    bannerVi: "Bạn đang xem trước 2 tin tức mới nhất. Đăng nhập hoặc đăng ký để đọc toàn bộ bản tin và tìm kiếm.",
    bannerEn: "You are previewing 2 latest news updates. Sign in or create an account to read all articles and search.",
    gateTitleVi: "Đăng nhập để đọc toàn bộ tin tức",
    gateTitleEn: "Sign in to read all news updates",
    gateDescVi: "Theo dõi đầy đủ thông báo học tập, sự kiện sinh viên, học bổng và tin mới từ ban biên tập STP.",
    gateDescEn: "Stay up to date with all campus announcements, student events, scholarships and STP updates.",
  },
  forum: {
    nounVi: "bài viết",
    nounEn: "posts",
    bannerVi: "Bạn đang xem trước 2 bài viết Forum. Đăng nhập hoặc đăng ký để xem thêm bài, đọc bình luận và thảo luận.",
    bannerEn: "You are previewing 2 Forum posts. Sign in or create an account to read more threads, view comments and join discussions.",
    gateTitleVi: "Đăng nhập để tham gia Forum STP",
    gateTitleEn: "Sign in to join the STP Forum",
    gateDescVi: "Xem toàn bộ bài viết, đọc bình luận, đặt câu hỏi, thả tim và chia sẻ kinh nghiệm cùng cộng đồng sinh viên.",
    gateDescEn: "Browse every thread, read comments, ask questions, react and share experiences with the student community.",
  },
};

export function GuestPreviewBanner({
  isEn,
  section,
}: {
  isEn: boolean;
  section: GuestPreviewSection;
}) {
  const copy = SECTION_COPY[section];
  return (
    <div className="guest-preview-banner" role="region" aria-label={isEn ? "Guest preview notice" : "Thông báo chế độ xem trước"}>
      <div className="guest-preview-banner-copy">
        <div className="guest-preview-banner-icon" aria-hidden="true">
          <Sparkles size={16} />
        </div>
        <div className="guest-preview-banner-text">
          <strong>{isEn ? "Guest preview mode" : "Chế độ xem trước cho khách"}</strong>
          <span>{isEn ? copy.bannerEn : copy.bannerVi}</span>
        </div>
      </div>
      <div className="guest-preview-banner-actions">
        <Link href="/login" className="btn btn-outline">
          <LogIn size={14} aria-hidden="true" />
          {isEn ? "Sign in" : "Đăng nhập"}
        </Link>
        <Link href="/register" className="btn btn-primary">
          <UserPlus size={14} aria-hidden="true" />
          {isEn ? "Register" : "Đăng ký"}
        </Link>
      </div>
    </div>
  );
}

export function GuestPreviewGate({
  isEn,
  section,
  hiddenCount,
  blurredContent,
}: {
  isEn: boolean;
  section: GuestPreviewSection;
  hiddenCount: number;
  blurredContent?: ReactNode;
}) {
  const copy = SECTION_COPY[section];
  const hasBlur = Boolean(blurredContent && hiddenCount > 0);
  const countLine = hiddenCount > 0
    ? (isEn
      ? `There ${hiddenCount === 1 ? "is" : "are"} ${hiddenCount} more ${copy.nounEn} hidden below. `
      : `Còn ${hiddenCount} ${copy.nounVi} khác đang được ẩn phía dưới. `)
    : "";

  return (
    <section
      className={`guest-blur-section${hasBlur ? " has-blur" : ""}`}
      aria-label={isEn ? "Member access required" : "Yêu cầu đăng nhập để xem thêm"}
    >
      {hasBlur && (
        <div className="guest-blur-layer" aria-hidden="true" inert>
          {blurredContent}
        </div>
      )}
      <div className="guest-gate-overlay">
        <div className="guest-gate-card">
          <div className="guest-gate-icon" aria-hidden="true">
            <LockKeyhole size={21} />
          </div>
          <h3>{isEn ? copy.gateTitleEn : copy.gateTitleVi}</h3>
          <p>
            {countLine}
            {isEn ? copy.gateDescEn : copy.gateDescVi}
          </p>
          <div className="guest-gate-actions">
            <Link href="/login" className="btn btn-primary">
              <LogIn size={15} aria-hidden="true" />
              {isEn ? "Sign in" : "Đăng nhập"}
            </Link>
            <Link href="/register" className="btn btn-outline">
              <UserPlus size={15} aria-hidden="true" />
              {isEn ? "Create account" : "Đăng ký"}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

export function GuestActionPrompt({
  isEn,
  message,
  className = "",
}: {
  isEn: boolean;
  message: string;
  className?: string;
}) {
  return (
    <div className={`guest-inline-prompt${className ? ` ${className}` : ""}`} role="status">
      <div className="guest-inline-prompt-copy">
        <LockKeyhole size={15} aria-hidden="true" />
        <span>{message}</span>
      </div>
      <div className="guest-inline-prompt-actions">
        <Link href="/login" className="btn btn-primary">
          <LogIn size={13} aria-hidden="true" />
          {isEn ? "Sign in" : "Đăng nhập"}
        </Link>
        <Link href="/register" className="btn btn-outline">
          <UserPlus size={13} aria-hidden="true" />
          {isEn ? "Register" : "Đăng ký"}
        </Link>
      </div>
    </div>
  );
}
