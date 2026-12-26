"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { ArrowLeft, ArrowUpRight, BriefcaseBusiness, CalendarClock, Check, Clipboard } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { SafeRichText } from "@/components/ui/safe-rich-text";
import { db } from "@/lib/firebase/client";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { useApp } from "@/components/providers/app-provider";
import {
  formatOpportunityDeadlineLabel,
  formatOpportunityMorePath,
  normalizeOpportunityImageUrl,
} from "@/lib/opportunity-helpers.mjs";

type OpportunityMoreRecord = {
  id: string;
  title: string;
  summary: string;
  details?: string;
  moreDetails?: string;
  category: string;
  reward?: string;
  deadline?: unknown;
  sourceUrl?: string;
  imageUrl?: string;
  imagePath?: string;
  hasUploadedMedia?: boolean;
  verified?: boolean;
  status?: string;
};

const CATEGORY_EN_MAP: Record<string, string> = {
  Freelance: "Freelance",
  "Part-time": "Part-time",
  "Cuộc thi": "Competitions",
  Bounty: "Bounties",
  "Học bổng": "Scholarships",
  "Thực tập": "Internships",
};

function isDataImageUrl(url?: string) {
  return Boolean(url && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(url));
}

function isProtectedStorageOpportunityUrl(url?: string) {
  if (!url) return false;
  if (url.includes("storage.googleapis.com") && /[?&](X-Goog-Signature|GoogleAccessId)=/.test(url)) return true;
  try {
    const parsed = new URL(url);
    if (!["storage.googleapis.com", "firebasestorage.googleapis.com"].includes(parsed.hostname)) {
      return false;
    }
    return decodeURIComponent(parsed.pathname).includes("/opportunity-images/");
  } catch {
    return false;
  }
}

function OpportunityMoreContent() {
  const searchParams = useSearchParams();
  const postId = searchParams.get("post")?.trim() || "";
  const { user, userRole, authLoading, accountReady, locale } = useApp();
  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const isEn = locale === "en";

  const [item, setItem] = useState<OpportunityMoreRecord | null>(null);
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [imgFailed, setImgFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [copyDone, setCopyDone] = useState(false);

  const loadPost = useCallback(async () => {
    if (authLoading || !accountReady) return;
    setLoading(true);
    setError("");
    setNotFound(false);
    setImgFailed(false);
    setImageUrl(undefined);

    if (!postId || !/^[A-Za-z0-9_-]{1,128}$/.test(postId)) {
      setItem(null);
      setNotFound(true);
      setLoading(false);
      return;
    }
    if (!db) {
      setError(isEn ? "Firebase is not configured." : "Firebase chưa được cấu hình.");
      setLoading(false);
      return;
    }

    try {
      const snap = await getDoc(doc(db, "opportunities", postId));
      if (!snap.exists()) {
        setItem(null);
        setNotFound(true);
        return;
      }
      const data = { id: snap.id, ...snap.data() } as OpportunityMoreRecord;
      if (data.status !== "published" && !isAdmin) {
        setItem(null);
        setNotFound(true);
        return;
      }
      setItem(data);

      // Priority 1: Firestore fallback media doc (works for all accounts & guests)
      if (data.hasUploadedMedia) {
        try {
          const mediaSnap = await getDoc(doc(db, "opportunityMedia", snap.id));
          const dataUrl = mediaSnap.exists() ? mediaSnap.data()?.imageDataUrl : null;
          if (typeof dataUrl === "string" && isDataImageUrl(dataUrl)) {
            setImageUrl(dataUrl);
            return;
          }
        } catch {
          // Continue to other image sources if fallback media doc is unavailable.
        }
      }

      // Priority 2: Protected Storage signed URL when Admin SDK is available
      if (user && (data.imagePath || isProtectedStorageOpportunityUrl(data.imageUrl))) {
        try {
          if (await isFirebaseAdminAvailable()) {
            let token = await user.getIdToken();
            let res = await fetch("/api/media/sign", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ opportunityIds: [snap.id] }),
              cache: "no-store",
            });
            if (res.status === 401 || res.status === 403) {
              token = await user.getIdToken(true);
              res = await fetch("/api/media/sign", {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify({ opportunityIds: [snap.id] }),
                cache: "no-store",
              });
            }
            if (res.ok) {
              const payload = (await res.json()) as { signedOpportunities?: Array<{ opportunityId: string; signedUrl: string }> };
              const signed = payload.signedOpportunities?.find((entry) => entry.opportunityId === snap.id)?.signedUrl;
              if (signed) {
                setImageUrl(signed);
                return;
              }
            }
          }
        } catch {
          // Fall through to normalized HTTPS URL if present.
        }
      }

      // Priority 3: Direct HTTPS image URL (normalizes Google Drive share links)
      if (data.imageUrl && data.imageUrl.startsWith("https://") && !isProtectedStorageOpportunityUrl(data.imageUrl)) {
        setImageUrl(normalizeOpportunityImageUrl(data.imageUrl));
      }
    } catch {
      setError(
        isEn
          ? "Unable to load this opportunity right now. Please try again."
          : "Không thể tải thông tin cơ hội lúc này. Vui lòng thử lại.",
      );
    } finally {
      setLoading(false);
    }
  }, [accountReady, authLoading, isAdmin, isEn, postId, user]);

  useEffect(() => {
    Promise.resolve().then(() => { void loadPost(); });
  }, [loadPost]);

  async function copyMoreLink() {
    if (!item || typeof window === "undefined") return;
    try {
      const shareUrl = `${window.location.origin}${formatOpportunityMorePath(item.id)}`;
      await navigator.clipboard.writeText(shareUrl);
      setCopyDone(true);
      window.setTimeout(() => setCopyDone(false), 1800);
    } catch {
      setError(isEn ? "Could not copy the link." : "Không thể sao chép liên kết.");
    }
  }

  const safeSourceUrl = item ? safeExternalUrl(item.sourceUrl) : null;
  const safeImageLink = imageUrl && !isDataImageUrl(imageUrl) ? safeExternalUrl(imageUrl) : null;
  const categoryLabel = item ? (isEn ? CATEGORY_EN_MAP[item.category] || item.category : item.category) : "";
  const richContent = item?.moreDetails?.trim() || item?.details?.trim() || item?.summary || "";

  return (
    <>
      <PageHeading
        eyebrow="OPPORTUNITY DETAILS"
        title={isEn ? "More details" : "Chi tiết cơ hội"}
        description={
          isEn
            ? "Full description, requirements, and application guidance."
            : "Thông tin chi tiết, yêu cầu và hướng dẫn tham gia."
        }
      />

      <div className="toolbar" style={{ marginBottom: 16 }}>
        <Link href="/opportunities" className="btn btn-outline">
          <ArrowLeft size={15} aria-hidden="true" />
          {isEn ? "Back to opportunities" : "Quay lại Kiếm tiền & cơ hội"}
        </Link>
        {item && (
          <Link href={`/opportunities?post=${encodeURIComponent(item.id)}`} className="btn btn-outline">
            {isEn ? "View summary card" : "Xem bản tóm tắt"}
          </Link>
        )}
      </div>

      {loading ? (
        <LoadingSkeleton rows={6} label={isEn ? "Loading opportunity details" : "Đang tải chi tiết cơ hội"} />
      ) : error ? (
        <ErrorState
          title={isEn ? "Could not load details" : "Không thể tải chi tiết"}
          description={error}
          retry={() => void loadPost()}
          retryLabel={isEn ? "Try again" : "Thử lại"}
        />
      ) : notFound || !item ? (
        <section className="card">
          <EmptyState
            icon={BriefcaseBusiness}
            title={isEn ? "Opportunity not found" : "Không tìm thấy bài đăng cơ hội"}
            description={
              isEn
                ? "This opportunity may have been removed or the link is invalid."
                : "Bài đăng này có thể đã bị gỡ hoặc đường dẫn không hợp lệ."
            }
          />
        </section>
      ) : (
        <article className="card card-pad opp-more-card">
          <div>
            <div className="opp-detail-meta" style={{ marginBottom: 10 }}>
              <span className="badge badge-blue">{categoryLabel}</span>
              {item.verified && (
                <span className="badge badge-green">
                  {isEn ? "Source verified" : "Đã xác minh nguồn"}
                </span>
              )}
            </div>
            <h2 className="opp-detail-title" style={{ margin: 0 }}>{item.title}</h2>
          </div>

          <div className="opp-detail-reward-box">
            <div>
              <span className="opp-detail-reward-label">{isEn ? "Income" : "Tiền thu nhập"}</span>
              <span className="opp-detail-reward-value">
                {item.reward || (isEn ? "Open details" : "Thỏa thuận / Chi tiết bên dưới")}
              </span>
            </div>
            <span className="opp-detail-deadline">
              <CalendarClock size={14} aria-hidden="true" />
              {formatOpportunityDeadlineLabel(item.deadline, formatDate, isEn)}
            </span>
          </div>

          {imageUrl && !imgFailed ? (
            <div className="opp-detail-image-wrap">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={imageUrl}
                src={imageUrl}
                alt={item.title}
                className="opp-detail-image"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
              />
            </div>
          ) : imgFailed && imageUrl ? (
            <div className="opp-detail-image-wrap">
              <div className="opp-image-fallback">
                <span>
                  {isEn
                    ? "Could not display the attached image directly."
                    : "Không thể hiển thị trực tiếp ảnh đính kèm."}
                </span>
                {safeImageLink && (
                  <a href={safeImageLink} target="_blank" rel="noopener noreferrer" className="btn btn-outline">
                    {isEn ? "Open image" : "Mở ảnh gốc"}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          ) : null}

          <SafeRichText className="opp-detail-rich-text" text={richContent} />

          <div className="opp-detail-actions">
            <BookmarkButton
              itemId={item.id}
              itemType="opportunity"
              title={item.title}
              path="/opportunities"
              category={item.category}
            />
            <div className="opp-detail-actions-right">
              <button type="button" className="btn btn-outline" onClick={() => void copyMoreLink()}>
                {copyDone ? <Check size={14} aria-hidden="true" /> : <Clipboard size={14} aria-hidden="true" />}
                {copyDone ? (isEn ? "Copied link" : "Đã sao chép") : (isEn ? "Copy link" : "Sao chép liên kết")}
              </button>
              {safeSourceUrl && (
                <a href={safeSourceUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
                  {isEn ? "Official source" : "Nguồn chính thức"}
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </article>
      )}
    </>
  );
}

export default function OpportunityMorePage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} label="Đang tải chi tiết cơ hội" />}>
      <OpportunityMoreContent />
    </Suspense>
  );
}
