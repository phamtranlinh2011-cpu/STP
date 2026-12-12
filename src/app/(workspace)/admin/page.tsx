"use client";

import { FormEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import {
  ArrowUpRight,
  BookOpen,
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  Coins,
  Crown,
  Minus,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { resolveAdminRole } from "@/lib/firebase/onboarding";
import { isPremiumToolPricing } from "@/lib/firebase/onboarding-helpers.mjs";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { logAdminAction } from "@/lib/audit-client";
import { syncSearchIndex } from "@/lib/search-client";
import {
  fetchDonationTransparency,
  recordAdminDonationAdjustment,
  type DonationLedgerItem,
} from "@/lib/donate/client";
import {
  DEFAULT_DONATE_PURPOSE_EN,
  DEFAULT_DONATE_PURPOSE_VI,
  formatMonthLabel,
  formatVnd,
  resolveEffectiveDonationSummary,
  type DonationOperation,
  type EffectiveDonationSummary,
} from "@/lib/donate/transparency-core.mjs";

type AdminTab = "materials" | "tools" | "opportunities" | "donate";
type MaterialStatus = "pending" | "published" | "rejected" | "archived";

type MaterialRecord = {
  id: string;
  title: string;
  summary: string;
  category: string;
  format?: string;
  sourceUrl?: string;
  authorId: string;
  authorName: string;
  reviewNote?: string;
  status: MaterialStatus;
  createdAt?: unknown;
};

type ToolRecord = {
  id: string;
  title: string;
  summary: string;
  category: string;
  pricing?: string;
  sourceUrl?: string;
  verified?: boolean;
  status: "draft" | "published" | "archived";
  createdAt?: unknown;
};

type OpportunityRecord = {
  id: string;
  title: string;
  summary: string;
  category: string;
  reward?: string;
  sourceUrl?: string;
  verified?: boolean;
  status: "draft" | "published" | "archived";
  createdAt?: unknown;
};

const TOOL_CATEGORIES = ["Học tập", "Lập trình", "AI & Tự động hóa", "Thiết kế", "Tiện ích"];
const OPP_CATEGORIES = ["Freelance", "Part-time", "Cuộc thi", "Bounty", "Học bổng", "Thực tập"];

function localizeToolCategory(value: string, isEn: boolean) {
  if (!isEn) return value;
  return ({ "Học tập": "Learning", "Lập trình": "Programming", "AI & Tự động hóa": "AI & Automation", "Thiết kế": "Design", "Tiện ích": "Utilities" } as Record<string, string>)[value] || value;
}

function localizeMaterialCategory(value: string, isEn: boolean) {
  if (!isEn) return value;
  return ({ "Giáo trình": "Textbooks", "Đề thi & Ôn tập": "Exams & Revision", "Slide & Ghi chú": "Slides & Notes", "Lập trình": "Programming", "Kỹ năng": "Skills", "Khác": "Other" } as Record<string, string>)[value] || value;
}

function localizeOpportunityCategory(value: string, isEn: boolean) {
  if (!isEn) return value;
  return ({ "Cuộc thi": "Competition", "Học bổng": "Scholarship", "Thực tập": "Internship" } as Record<string, string>)[value] || value;
}

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function materialStatusInfo(status: MaterialStatus, isEn: boolean) {
  if (status === "published") return { label: isEn ? "Approved" : "Đã duyệt", className: "badge badge-green" };
  if (status === "rejected") return { label: isEn ? "Rejected" : "Đã từ chối", className: "badge badge-red" };
  if (status === "archived") return { label: isEn ? "Archived" : "Lưu trữ", className: "badge" };
  return { label: isEn ? "Pending review" : "Chờ duyệt", className: "badge badge-blue" };
}

function AdminPageInner() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab");
  const { user, authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [role, setRole] = useState<string | undefined>();
  const [checkingRole, setCheckingRole] = useState(true);
  const urlTab: AdminTab =
    initialTab === "tools" ||
    initialTab === "opportunities" ||
    initialTab === "materials" ||
    initialTab === "donate"
      ? initialTab
      : "materials";
  const [manualTab, setManualTab] = useState<{ forUrlTab: AdminTab; tab: AdminTab } | null>(null);
  const activeTab = manualTab && manualTab.forUrlTab === urlTab ? manualTab.tab : urlTab;
  const setActiveTab = useCallback(
    (tab: AdminTab) => {
      setManualTab({ forUrlTab: urlTab, tab });
    },
    [urlTab],
  );
  const [materialFilter, setMaterialFilter] = useState<"all" | MaterialStatus>("pending");

  const [materials, setMaterials] = useState<MaterialRecord[]>([]);
  const [tools, setTools] = useState<ToolRecord[]>([]);
  const [opportunities, setOpportunities] = useState<OpportunityRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  // Tool creation form
  const [toolTitle, setToolTitle] = useState("");
  const [toolCategory, setToolCategory] = useState(TOOL_CATEGORIES[0]);
  const [toolPricing, setToolPricing] = useState("Miễn phí");
  const [toolUrl, setToolUrl] = useState("");
  const [toolSummary, setToolSummary] = useState("");
  const [creatingTool, setCreatingTool] = useState(false);

  // Opportunity creation form
  const [oppTitle, setOppTitle] = useState("");
  const [oppCategory, setOppCategory] = useState(OPP_CATEGORIES[0]);
  const [oppReward, setOppReward] = useState("");
  const [oppUrl, setOppUrl] = useState("");
  const [oppSummary, setOppSummary] = useState("");
  const [creatingOpp, setCreatingOpp] = useState(false);

  // Donate transparency & manual adjustment state
  const [donateSummary, setDonateSummary] = useState<EffectiveDonationSummary>(() =>
    resolveEffectiveDonationSummary(null),
  );
  const [donateLedger, setDonateLedger] = useState<DonationLedgerItem[]>([]);
  const [donateError, setDonateError] = useState("");
  const [donateOperation, setDonateOperation] = useState<DonationOperation>("add_received");
  const [donateAmountInput, setDonateAmountInput] = useState("");
  const [donateNoteInput, setDonateNoteInput] = useState("");
  const [donatePurposeInput, setDonatePurposeInput] = useState(DEFAULT_DONATE_PURPOSE_VI);
  const [donateApplyToMonth, setDonateApplyToMonth] = useState(true);
  const [savingDonate, setSavingDonate] = useState(false);

  useEffect(() => {
    let active = true;

    async function check() {
      if (authLoading || !accountReady) return;
      await Promise.resolve();
      if (!active) return;
      setCheckingRole(true);

      if (!user || !user.emailVerified) {
        if (active) {
          setRole(undefined);
          setCheckingRole(false);
        }
        return;
      }

      try {
        const token = await user.getIdTokenResult();
        let dbRole: unknown;
        if (token.claims.mustChangePassword !== true && db) {
          try {
            const adminSnap = await getDoc(doc(db, "admins", user.uid));
            dbRole = adminSnap.data()?.role;
          } catch {
            // No admins doc for non-admin accounts.
          }
        }
        const nextRole = resolveAdminRole({
          tokenRole: token.claims.role,
          adminDocRole: dbRole,
          email: user.email,
          emailVerified: user.emailVerified,
          mustChangePassword: token.claims.mustChangePassword === true,
        }) ?? undefined;
        if (active) {
          setRole(nextRole);
        }
      } catch {
        if (active) setRole(undefined);
      } finally {
        if (active) setCheckingRole(false);
      }
    }

    void check();
    return () => {
      active = false;
    };
  }, [authLoading, accountReady, user]);

  const effectiveRole = role || userRole || undefined;
  const hasAdminAccess = effectiveRole === "admin" || effectiveRole === "super_admin";

  const loadAdminData = useCallback(async () => {
    if (!db || !hasAdminAccess || checkingRole) return;
    await Promise.resolve();
    setLoadingData(true);
    setLoadError("");
    setError("");
    try {
      const fetchList = async <T extends { createdAt?: unknown }>(name: string) => {
        try {
          const snap = await getDocs(query(collection(db!, name), orderBy("createdAt", "desc"), limit(50)));
          return snap.docs.map((d) => ({ id: d.id, ...d.data() } as T & { id: string }));
        } catch (indexErr) {
          const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
          if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
            const snap = await getDocs(query(collection(db!, name), limit(50)));
            return snap.docs
              .map((d) => ({ id: d.id, ...d.data() } as T & { id: string }))
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          }
          throw indexErr;
        }
      };

      const [matRows, toolRows, oppRows, donateResult] = await Promise.all([
        fetchList<MaterialRecord>("materials"),
        fetchList<ToolRecord>("tools"),
        fetchList<OpportunityRecord>("opportunities"),
        fetchDonationTransparency().catch((donErr) => {
          setDonateError(
            isEnRef.current
              ? "Unable to load donation transparency data."
              : "Không thể tải dữ liệu minh bạch đóng góp.",
          );
          void donErr;
          return null;
        }),
      ]);
      setMaterials(matRows);
      setTools(toolRows);
      setOpportunities(oppRows);
      if (donateResult) {
        setDonateSummary(donateResult.summary);
        setDonateLedger(donateResult.ledger);
        setDonatePurposeInput(donateResult.summary.purpose);
        setDonateError("");
      }
    } catch (err) {
      setLoadError(isEnRef.current ? "Unable to load admin data from Firestore." : "Không thể tải dữ liệu quản trị từ Firestore.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.LIST, "materials");
      }
    } finally {
      setLoadingData(false);
    }
  }, [hasAdminAccess, checkingRole]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAdminData();
    });
    return () => { active = false; };
  }, [loadAdminData]);

  async function moderateMaterial(item: MaterialRecord, nextStatus: MaterialStatus) {
    if (!db) return;
    setBusyId(item.id);
    setError("");
    setMessage("");
    const note = (reviewNotes[item.id] ?? "").trim().slice(0, 500);
    try {
      await updateDoc(doc(db, "materials", item.id), {
        status: nextStatus,
        ...(note ? { reviewNote: note } : {}),
        updatedAt: serverTimestamp(),
      });
      if (nextStatus === "published" && user) void syncSearchIndex(user, "materials", item.id).catch(() => setError(isEn ? "Material approved, but its search index has not updated yet." : "Tài liệu đã duyệt nhưng chỉ mục tìm kiếm chưa cập nhật."));
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === item.id ? { ...m, status: nextStatus, ...(note ? { reviewNote: note } : {}) } : m,
        ),
      );
      await logAdminAction(`material.${nextStatus}`, "material", item.id, `Changed material status: ${item.title}`);
      setMessage(
        nextStatus === "published"
          ? (isEn ? `Approved and published "${item.title}".` : `Đã duyệt và xuất bản "${item.title}".`)
          : nextStatus === "rejected"
            ? (isEn ? `Rejected "${item.title}".` : `Đã từ chối "${item.title}".`)
            : (isEn ? `Updated status for "${item.title}".` : `Đã cập nhật trạng thái "${item.title}".`),
      );
    } catch (err) {
      setError(isEn ? "Unable to update the material status." : "Không thể cập nhật trạng thái tài liệu.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.UPDATE, `materials/${item.id}`);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function removeItem(colName: "materials" | "tools" | "opportunities", id: string, titleText: string) {
    if (!db) return;
    setBusyId(id);
    setError("");
    setMessage("");
    try {
      await deleteDoc(doc(db, colName, id));
      if (colName === "materials") setMaterials((prev) => prev.filter((x) => x.id !== id));
      if (colName === "tools") setTools((prev) => prev.filter((x) => x.id !== id));
      if (colName === "opportunities") setOpportunities((prev) => prev.filter((x) => x.id !== id));
      await logAdminAction(`${colName}.delete`, colName.slice(0, -1), id, `Deleted ${colName}: ${titleText}`);
      setMessage(isEn ? `Deleted "${titleText}".` : `Đã xóa "${titleText}".`);
    } catch (err) {
      setError(isEn ? "Unable to delete this item." : "Không thể xóa mục này.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.DELETE, `${colName}/${id}`);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function createTool(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) return;
    setError("");
    setMessage("");

    const cleanTitle = toolTitle.trim().slice(0, 160);
    const cleanSummary = toolSummary.trim().slice(0, 2000);
    const cleanCategory = toolCategory.trim().slice(0, 60);
    const cleanPricing = toolPricing.trim().slice(0, 120);
    const rawUrl = toolUrl.trim();
    const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;

    if (cleanTitle.length < 3 || cleanSummary.length < 10) {
      setError(isEn ? "Tool name must contain at least 3 characters and description at least 10 characters." : "Tên tool cần ít nhất 3 ký tự và mô tả ít nhất 10 ký tự.");
      return;
    }
    if (rawUrl && !validUrl) {
      setError(isEn ? "Tool URL must start with https:// or http://." : "URL công cụ phải bắt đầu bằng https:// hoặc http://.");
      return;
    }

    setCreatingTool(true);
    try {
      const ref = await addDoc(collection(db, "tools"), {
        title: cleanTitle,
        summary: cleanSummary,
        category: cleanCategory,
        ...(cleanPricing ? { pricing: cleanPricing } : {}),
        ...(validUrl ? { sourceUrl: validUrl } : {}),
        verified: true,
        status: "published",
        createdAt: serverTimestamp(),
      });
      void syncSearchIndex(user, "tools", ref.id).catch(() => setError(isEn ? "Tool created, but its search index has not updated yet." : "Tool đã tạo nhưng chỉ mục tìm kiếm chưa cập nhật."));
      setTools((prev) => [
        {
          id: ref.id,
          title: cleanTitle,
          summary: cleanSummary,
          category: cleanCategory,
          ...(cleanPricing ? { pricing: cleanPricing } : {}),
          ...(validUrl ? { sourceUrl: validUrl } : {}),
          verified: true,
          status: "published",
          createdAt: new Date(),
        },
        ...prev,
      ]);
      setToolTitle("");
      setToolPricing("Miễn phí");
      setToolUrl("");
      setToolSummary("");
      await logAdminAction("tool.create", "tool", ref.id, `Created tool: ${cleanTitle}`);
      setMessage(isEn ? `Published tool "${cleanTitle}".` : `Đã đăng tool "${cleanTitle}" lên trang Tool.`);
    } catch (err) {
      setError(isEn ? "Unable to create the tool." : "Không thể tạo tool mới.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.CREATE, "tools");
      }
    } finally {
      setCreatingTool(false);
    }
  }

  async function createOpportunity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) return;
    setError("");
    setMessage("");

    const cleanTitle = oppTitle.trim().slice(0, 160);
    const cleanSummary = oppSummary.trim().slice(0, 2000);
    const cleanCategory = oppCategory.trim().slice(0, 60);
    const cleanReward = oppReward.trim().slice(0, 120);
    const rawUrl = oppUrl.trim();
    const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;

    if (cleanTitle.length < 3 || cleanSummary.length < 10) {
      setError(isEn ? "Opportunity title must contain at least 3 characters and description at least 10 characters." : "Tiêu đề cơ hội cần ít nhất 3 ký tự và mô tả ít nhất 10 ký tự.");
      return;
    }
    if (rawUrl && !validUrl) {
      setError(isEn ? "Opportunity URL must start with https:// or http://." : "URL cơ hội phải bắt đầu bằng https:// hoặc http://.");
      return;
    }

    setCreatingOpp(true);
    try {
      const ref = await addDoc(collection(db, "opportunities"), {
        title: cleanTitle,
        summary: cleanSummary,
        category: cleanCategory,
        ...(cleanReward ? { reward: cleanReward } : {}),
        ...(validUrl ? { sourceUrl: validUrl } : {}),
        verified: true,
        status: "published",
        createdAt: serverTimestamp(),
      });
      void syncSearchIndex(user, "opportunities", ref.id).catch(() => setError(isEn ? "Opportunity created, but its search index has not updated yet." : "Cơ hội đã tạo nhưng chỉ mục tìm kiếm chưa cập nhật."));
      setOpportunities((prev) => [
        {
          id: ref.id,
          title: cleanTitle,
          summary: cleanSummary,
          category: cleanCategory,
          ...(cleanReward ? { reward: cleanReward } : {}),
          ...(validUrl ? { sourceUrl: validUrl } : {}),
          verified: true,
          status: "published",
          createdAt: new Date(),
        },
        ...prev,
      ]);
      setOppTitle("");
      setOppReward("");
      setOppUrl("");
      setOppSummary("");
      await logAdminAction("opportunity.create", "opportunity", ref.id, `Created opportunity: ${cleanTitle}`);
      setMessage(isEn ? `Published opportunity "${cleanTitle}".` : `Đã đăng cơ hội "${cleanTitle}" lên trang cơ hội.`);
    } catch (err) {
      setError(isEn ? "Unable to create the opportunity." : "Không thể tạo cơ hội mới.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.CREATE, "opportunities");
      }
    } finally {
      setCreatingOpp(false);
    }
  }

  async function handleDonationAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setDonateError("");

    const normalizedDigits = donateAmountInput.replace(/[.,\s_]/g, "");
    const amountVnd = Number(normalizedDigits);
    if (!Number.isInteger(amountVnd) || amountVnd < 1 || amountVnd > 1000000000) {
      setError(
        isEn
          ? "Please enter a valid whole VND amount between 1 and 1,000,000,000."
          : "Vui lòng nhập số tiền VNĐ nguyên hợp lệ từ 1 đến 1.000.000.000.",
      );
      return;
    }

    const cleanPurpose = donatePurposeInput.trim().slice(0, 300);
    if (cleanPurpose && cleanPurpose.length < 3) {
      setError(
        isEn
          ? "Purpose must be at least 3 characters long."
          : "Mục đích sử dụng cần ít nhất 3 ký tự.",
      );
      return;
    }

    setSavingDonate(true);
    try {
      const result = await recordAdminDonationAdjustment({
        operation: donateOperation,
        amountVnd,
        note: donateNoteInput,
        applyToMonth: donateOperation === "subtract_received" ? donateApplyToMonth : undefined,
        purpose: cleanPurpose || undefined,
      });
      setDonateSummary(result.summary);
      setDonateLedger((prev) => [result.ledgerEntry, ...prev].slice(0, 30));
      setDonatePurposeInput(result.summary.purpose);
      setDonateAmountInput("");
      setDonateNoteInput("");
      await logAdminAction(
        `donate.${donateOperation}`,
        "donation",
        result.ledgerEntry.id,
        `${donateOperation}: ${formatVnd(amountVnd)}${result.ledgerEntry.note ? ` (${result.ledgerEntry.note})` : ""}`,
      );
      setMessage(
        isEn
          ? `Recorded ${formatVnd(amountVnd)} adjustment and updated public donation transparency.`
          : `Đã ghi nhận điều chỉnh ${formatVnd(amountVnd)} và cập nhật bảng minh bạch công khai.`,
      );
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "AMOUNT_EXCEEDS_TOTAL_RECEIVED") {
        setError(
          isEn
            ? "Cannot subtract more than total received funds."
            : "Không thể trừ vượt quá tổng số tiền đã nhận.",
        );
      } else if (code === "AMOUNT_EXCEEDS_TOTAL_USED") {
        setError(
          isEn
            ? "Cannot subtract more than total used funds."
            : "Không thể trừ vượt quá tổng số tiền đã sử dụng.",
        );
      } else if (code === "DONATION_LIMIT_EXCEEDED") {
        setError(
          isEn
            ? "Resulting amount exceeds the allowed ceiling."
            : "Số tiền sau điều chỉnh vượt quá giới hạn cho phép.",
        );
      } else if (code === "INVALID_DONATION_AMOUNT") {
        setError(
          isEn
            ? "Invalid VND amount."
            : "Số tiền VNĐ không hợp lệ.",
        );
      } else {
        setError(
          isEn
            ? "Unable to update donation transparency record."
            : "Không thể cập nhật dữ liệu minh bạch đóng góp.",
        );
      }
    } finally {
      setSavingDonate(false);
    }
  }

  const pendingCount = useMemo(() => materials.filter((m) => m.status === "pending").length, [materials]);
  const filteredMaterials = useMemo(
    () => (materialFilter === "all" ? materials : materials.filter((m) => m.status === materialFilter)),
    [materials, materialFilter],
  );

  return (
    <>
      <PageHeading
        eyebrow="CONTROL CENTER"
        title={isEn ? "STP administration" : "Quản trị STP"}
        description={isEn ? "Review member-submitted materials, manage student tools and publish opportunities for the community." : "Kiểm duyệt tài liệu do thành viên gửi lên, quản lý Tool và đăng tải cơ hội mới cho cộng đồng."}
      />
      {checkingRole ? (
        <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>
      ) : !hasAdminAccess ? (
        <section className="card card-pad" style={{ textAlign: "center", padding: 42 }}>
          <ShieldAlert size={34} color="var(--red)" />
          <h2 className="section-title" style={{ marginTop: 12 }}>{isEn ? "Access denied" : "Không có quyền truy cập"}</h2>
          <p className="muted">{isEn ? "This area is restricted to verified STP administrators." : "Khu vực này chỉ dành cho tài khoản quản trị viên STP đã xác minh."}</p>
        </section>
      ) : (
        <>
          <div className="grid three-col" style={{ marginBottom: 20 }}>
            <section className="card card-pad">
              <div className="stat-top">
                <span>{isEn ? "Materials pending review" : "Tài liệu chờ duyệt"}</span>
                <span className="stat-icon"><Clock3 size={17} /></span>
              </div>
              <div className="stat-value">{pendingCount}</div>
              <div className="stat-foot">{isEn ? `${materials.length} materials submitted` : `Tổng ${materials.length} tài liệu đã gửi`}</div>
            </section>
            <section className="card card-pad">
              <div className="stat-top">
                <span>{isEn ? "Published tools" : "Tool đang hiển thị"}</span>
                <span className="stat-icon"><Wrench size={17} /></span>
              </div>
              <div className="stat-value">{tools.filter((x) => x.status === "published").length}</div>
              <div className="stat-foot">{isEn ? `${tools.length} tools` : `Tổng ${tools.length} công cụ`}</div>
            </section>
            <section className="card card-pad">
              <div className="stat-top">
                <span>{isEn ? "Open opportunities" : "Cơ hội đang mở"}</span>
                <span className="stat-icon"><BriefcaseBusiness size={17} /></span>
              </div>
              <div className="stat-value">{opportunities.filter((x) => x.status === "published").length}</div>
              <div className="stat-foot">{isEn ? `${opportunities.length} opportunities` : `Tổng ${opportunities.length} cơ hội`}</div>
            </section>
          </div>

          <div className="toolbar" style={{ marginBottom: 18, flexWrap: "wrap" }}>
            <Link className="btn btn-outline" href="/admin/news">{isEn ? "News" : "Tin tức"}</Link>
            <Link className="btn btn-outline" href="/admin/reports">{isEn ? "Reports" : "Báo cáo"}</Link>
            <Link className="btn btn-outline" href="/admin/audit">{isEn ? "Audit log" : "Nhật ký quản trị"}</Link>
            <Link className="btn btn-outline" href="/admin/notifications">{isEn ? "Notifications" : "Thông báo"}</Link>
            <Link className="btn btn-outline" href="/admin/deletion-requests">{isEn ? "Account deletion requests" : "Yêu cầu xóa tài khoản"}</Link>
            <Link className="btn btn-outline" href="/admin/monitoring">{isEn ? "Monitoring" : "Giám sát"}</Link>
            {effectiveRole === "super_admin" && <Link className="btn btn-outline" href="/admin/users">{isEn ? "Members" : "Thành viên"}</Link>}
          </div>
          <div className="toolbar" style={{ marginBottom: 18, flexWrap: "wrap" }} role="tablist" aria-label={isEn ? "Admin management sections" : "Các mục quản trị"}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "materials"}
              className={`btn ${activeTab === "materials" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setActiveTab("materials")}
            >
              <BookOpen size={15} aria-hidden="true" />
              {isEn ? "Review materials" : "Duyệt tài liệu"} {pendingCount > 0 ? `(${pendingCount})` : ""}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "tools"}
              className={`btn ${activeTab === "tools" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setActiveTab("tools")}
            >
              <Wrench size={15} aria-hidden="true" />
              {isEn ? "Manage tools" : "Quản lý Tool"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "opportunities"}
              className={`btn ${activeTab === "opportunities" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setActiveTab("opportunities")}
            >
              <BriefcaseBusiness size={15} aria-hidden="true" />
              {isEn ? "Manage opportunities" : "Quản lý cơ hội"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "donate"}
              className={`btn ${activeTab === "donate" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setActiveTab("donate")}
            >
              <Coins size={15} aria-hidden="true" />
              {isEn ? "Manage Donate" : "Quản lý Donate"}
            </button>
          </div>

          {error && <div className="alert" role="status">{error}</div>}
          {message && <div className="alert success" role="status">{message}</div>}

          {activeTab === "materials" && (
            <section className="card card-pad">
              <div className="panel-head">
                <div>
                  <h2 className="section-title">{isEn ? "Community material moderation" : "Kiểm duyệt tài liệu cộng đồng"}</h2>
                  <p className="section-subtitle">
                    {isEn ? "Member submissions are held for review and appear on Materials only after approval." : "Tài liệu thành viên gửi lên mặc định chờ duyệt và chỉ hiển thị ở trang Tài liệu sau khi bạn xác nhận."}
                  </p>
                </div>
                <div className="toolbar" role="group" aria-label={isEn ? "Material status filters" : "Lọc trạng thái tài liệu"}>
                  {(["pending", "published", "rejected", "all"] as const).map((statusKey) => (
                    <button
                      key={statusKey}
                      type="button"
                      aria-pressed={materialFilter === statusKey}
                      className={`btn ${materialFilter === statusKey ? "btn-primary" : "btn-outline"}`}
                      style={{ minHeight: 32, padding: "0 11px" }}
                      onClick={() => setMaterialFilter(statusKey)}
                    >
                      {statusKey === "pending"
                        ? (isEn ? `Pending (${pendingCount})` : `Chờ duyệt (${pendingCount})`)
                        : statusKey === "published"
                          ? (isEn ? "Approved" : "Đã duyệt")
                          : statusKey === "rejected"
                            ? (isEn ? "Rejected" : "Từ chối")
                            : (isEn ? "All" : "Tất cả")}
                    </button>
                  ))}
                </div>
              </div>

              {loadingData ? (
                <LoadingSkeleton rows={4} label={isEn ? "Loading materials" : "Đang tải tài liệu"}/>
              ) : loadError && materials.length === 0 ? (
                <ErrorState title={isEn ? "Materials could not be loaded" : "Không thể tải tài liệu"} description={loadError} retry={() => void loadAdminData()} retryLabel={isEn ? "Try again" : "Thử lại"}/>
              ) : filteredMaterials.length === 0 ? (
                <EmptyState
                  icon={BookOpen}
                  title={isEn ? "No materials in this view" : "Không có tài liệu trong mục này"}
                  description={isEn ? "New member submissions will appear here for review." : "Khi thành viên gửi tài liệu mới, danh sách chờ duyệt sẽ hiển thị tại đây."}
                />
              ) : (
                <div className="grid">
                  {filteredMaterials.map((item) => {
                    const badge = materialStatusInfo(item.status, isEn);
                    const safeUrl = safeExternalUrl(item.sourceUrl);
                    const isBusy = busyId === item.id;
                    return (
                      <article className="card item-card" key={item.id} style={{ boxShadow: "none" }}>
                        <div className="item-meta">
                          <span className={badge.className}>{badge.label}</span>
                          <span className="badge badge-blue">{localizeMaterialCategory(item.category, isEn)}</span>
                          {item.format && <span className="badge">{item.format}</span>}
                          <span>·</span>
                          <span>{isEn ? "Submitted by:" : "Người gửi:"} {item.authorName}</span>
                          <span>·</span>
                          <span>{formatDate(item.createdAt)}</span>
                        </div>
                        <h3>{item.title}</h3>
                        <p style={{ whiteSpace: "pre-wrap" }}>{item.summary}</p>
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-link"
                            style={{ display: "inline-block", marginTop: 10 }}
                          >
                            {isEn ? "Check material link" : "Kiểm tra liên kết tài liệu"} <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} />
                          </a>
                        )}
                        <div className="field" style={{ marginTop: 14, marginBottom: 10 }}>
                          <label htmlFor={`note-${item.id}`}>{isEn ? "Review note (optional)" : "Ghi chú duyệt (tùy chọn)"}</label>
                          <input
                            id={`note-${item.id}`}
                            maxLength={500}
                            value={reviewNotes[item.id] ?? item.reviewNote ?? ""}
                            onChange={(e) => setReviewNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                            placeholder={isEn ? "Enter a rejection reason or a note for the member..." : "Nhập lý do từ chối hoặc ghi chú cho thành viên..."}
                          />
                        </div>
                        <div className="toolbar">
                          {item.status !== "published" && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={isBusy}
                              onClick={() => void moderateMaterial(item, "published")}
                            >
                              <CheckCircle2 size={14} />
                              {isEn ? "Approve & publish" : "Duyệt đăng"}
                            </button>
                          )}
                          {item.status !== "rejected" && (
                            <button
                              type="button"
                              className="btn btn-outline"
                              disabled={isBusy}
                              onClick={() => void moderateMaterial(item, "rejected")}
                            >
                              <XCircle size={14} />
                              {isEn ? "Reject" : "Từ chối"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={isBusy}
                            onClick={() => void removeItem("materials", item.id, item.title)}
                          >
                            <Trash2 size={14} />
                            {isEn ? "Delete" : "Xóa"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {activeTab === "tools" && (
            <div className="grid two-col">
              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">{isEn ? `Tools (${tools.length})` : `Danh sách Tool (${tools.length})`}</h2>
                    <p className="section-subtitle">{isEn ? "Displayed on the Tools page" : "Hiển thị tại trang Tool trong workspace"}</p>
                  </div>
                </div>
                {loadingData ? (
                  <LoadingSkeleton rows={4} label={isEn ? "Loading items" : "Đang tải nội dung"}/>
                ) : loadError && tools.length === 0 ? (
                  <ErrorState
                    title={isEn ? "Could not load tools" : "Không thể tải danh sách Tool"}
                    description={loadError}
                    retry={() => void loadAdminData()}
                    retryLabel={isEn ? "Retry" : "Thử lại"}
                  />
                ) : tools.length === 0 ? (
                  <EmptyState
                    icon={Wrench}
                    title={isEn ? "No tools yet" : "Chưa có tool nào"}
                    description={isEn ? "Use the form beside this list to publish the first tool." : "Dùng biểu mẫu bên cạnh để đăng tool đầu tiên."}
                  />
                ) : (
                  <div className="list">
                    {tools.map((item) => {
                      const safeUrl = safeExternalUrl(item.sourceUrl);
                      return (
                        <div className="list-row" key={item.id}>
                          <div className="list-icon"><Wrench size={17} /></div>
                          <div className="list-main">
                            <div className="toolbar" style={{ justifyContent: "space-between" }}>
                              <strong>{item.title}</strong>
                              <span className="badge badge-blue">{localizeToolCategory(item.category, isEn)}</span>
                            </div>
                            <p>{item.summary}</p>
                            <div className="toolbar" style={{ marginTop: 8 }}>
                              {isPremiumToolPricing(item.pricing) ? (
                                <span className="badge tool-premium-badge">
                                  <Crown size={11} aria-hidden="true" />
                                  Premium
                                </span>
                              ) : (
                                <span className="badge">{isEn ? "Free" : "Miễn phí"}</span>
                              )}
                              {safeUrl && (
                                <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                                  {isEn ? "Open link" : "Mở liên kết"} <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
                                </a>
                              )}
                              <button
                                type="button"
                                className="btn btn-danger"
                                style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                                disabled={busyId === item.id}
                                onClick={() => void removeItem("tools", item.id, item.title)}
                              >
                                <Trash2 size={12} />
                                {isEn ? "Delete" : "Xóa"}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">{isEn ? "Add a tool" : "Thêm Tool mới"}</h2>
                    <p className="section-subtitle">{isEn ? "Publish on the Tools page immediately" : "Xuất bản ngay lên trang Tool"}</p>
                  </div>
                </div>
                <form onSubmit={createTool}>
                  <div className="field">
                    <label htmlFor="tool-title">{isEn ? "Tool name" : "Tên công cụ"}</label>
                    <input
                      id="tool-title"
                      required
                      minLength={3}
                      maxLength={160}
                      value={toolTitle}
                      onChange={(e) => setToolTitle(e.target.value)}
                      placeholder={isEn ? "Example: Notion Student Plus" : "Ví dụ: Notion Student Plus"}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="tool-category">{isEn ? "Category" : "Danh mục"}</label>
                    <select id="tool-category" value={toolCategory} onChange={(e) => setToolCategory(e.target.value)}>
                      {TOOL_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{localizeToolCategory(c, isEn)}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="tool-pricing">{isEn ? "Price / Plan" : "Chi phí / Gói"}</label>
                    <select id="tool-pricing" value={toolPricing} onChange={(e) => setToolPricing(e.target.value)}>
                      <option value="Miễn phí">{isEn ? "Free" : "Miễn phí"}</option>
                      <option value="Premium">Premium</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="tool-url">{isEn ? "Official link" : "Liên kết chính thức"}</label>
                    <input
                      id="tool-url"
                      type="url"
                      maxLength={2048}
                      value={toolUrl}
                      onChange={(e) => setToolUrl(e.target.value)}
                      placeholder="https://..."
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="tool-summary">{isEn ? "Tool description" : "Mô tả công cụ"}</label>
                    <textarea
                      id="tool-summary"
                      rows={4}
                      required
                      minLength={10}
                      maxLength={2000}
                      value={toolSummary}
                      onChange={(e) => setToolSummary(e.target.value)}
                      placeholder={isEn ? "How does this tool help with learning and practice?" : "Công cụ giúp ích gì cho việc học và thực hành..."}
                    />
                  </div>
                  <button className="btn btn-primary" type="submit" style={{ width: "100%" }} disabled={creatingTool}>
                    <Plus size={15} />
                    {creatingTool ? (isEn ? "Publishing..." : "Đang đăng...") : (isEn ? "Publish tool" : "Đăng Tool")}
                  </button>
                </form>
              </section>
            </div>
          )}

          {activeTab === "opportunities" && (
            <div className="grid two-col">
              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">{isEn ? `Published opportunities (${opportunities.length})` : `Cơ hội đã đăng (${opportunities.length})`}</h2>
                    <p className="section-subtitle">{isEn ? "Displayed on the Opportunities page" : "Hiển thị tại trang Kiếm tiền"}</p>
                  </div>
                </div>
                {loadingData ? (
                  <LoadingSkeleton rows={4} label={isEn ? "Loading items" : "Đang tải nội dung"}/>
                ) : loadError && opportunities.length === 0 ? (
                  <ErrorState
                    title={isEn ? "Could not load opportunities" : "Không thể tải danh sách cơ hội"}
                    description={loadError}
                    retry={() => void loadAdminData()}
                    retryLabel={isEn ? "Retry" : "Thử lại"}
                  />
                ) : opportunities.length === 0 ? (
                  <EmptyState
                    icon={BriefcaseBusiness}
                    title={isEn ? "No opportunities yet" : "Chưa có cơ hội nào"}
                    description={isEn ? "Use the form beside this list to publish the first opportunity." : "Dùng biểu mẫu bên cạnh để đăng cơ hội đầu tiên."}
                  />
                ) : (
                  <div className="list">
                    {opportunities.map((item) => {
                      const safeUrl = safeExternalUrl(item.sourceUrl);
                      return (
                        <div className="list-row" key={item.id}>
                          <div className="list-icon"><BriefcaseBusiness size={17} /></div>
                          <div className="list-main">
                            <div className="toolbar" style={{ justifyContent: "space-between" }}>
                              <strong>{item.title}</strong>
                              <span className="badge badge-blue">{localizeOpportunityCategory(item.category, isEn)}</span>
                            </div>
                            <p>{item.summary}</p>
                            <div className="toolbar" style={{ marginTop: 8 }}>
                              <span className="badge">{item.reward || (isEn ? "View details" : "Xem chi tiết")}</span>
                              {safeUrl && (
                                <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                                  {isEn ? "Open link" : "Mở liên kết"} <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
                                </a>
                              )}
                              <button
                                type="button"
                                className="btn btn-danger"
                                style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                                disabled={busyId === item.id}
                                onClick={() => void removeItem("opportunities", item.id, item.title)}
                              >
                                <Trash2 size={12} />
                                {isEn ? "Delete" : "Xóa"}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">{isEn ? "Add an opportunity" : "Thêm cơ hội mới"}</h2>
                    <p className="section-subtitle">{isEn ? "Publish on the Opportunities page" : "Xuất bản lên trang Kiếm tiền & cơ hội"}</p>
                  </div>
                </div>
                <form onSubmit={createOpportunity}>
                  <div className="field">
                    <label htmlFor="opp-title">{isEn ? "Opportunity title" : "Tiêu đề cơ hội"}</label>
                    <input
                      id="opp-title"
                      required
                      minLength={3}
                      maxLength={160}
                      value={oppTitle}
                      onChange={(e) => setOppTitle(e.target.value)}
                      placeholder={isEn ? "Example: Future Engineers Scholarship 2026" : "Ví dụ: Học bổng Kỹ sư tài năng 2026"}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="opp-category">{isEn ? "Category" : "Danh mục"}</label>
                    <select id="opp-category" value={oppCategory} onChange={(e) => setOppCategory(e.target.value)}>
                      {OPP_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{localizeOpportunityCategory(c, isEn)}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="opp-reward">{isEn ? "Reward / Support" : "Phần thưởng / Mức hỗ trợ"}</label>
                    <input
                      id="opp-reward"
                      maxLength={120}
                      value={oppReward}
                      onChange={(e) => setOppReward(e.target.value)}
                      placeholder={isEn ? "Example: VND 5,000,000 / 100% scholarship" : "Ví dụ: 5.000.000đ / Học bổng 100%"}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="opp-url">{isEn ? "Official source" : "Nguồn chính thức"}</label>
                    <input
                      id="opp-url"
                      type="url"
                      maxLength={2048}
                      value={oppUrl}
                      onChange={(e) => setOppUrl(e.target.value)}
                      placeholder="https://..."
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="opp-summary">{isEn ? "Detailed description" : "Mô tả chi tiết"}</label>
                    <textarea
                      id="opp-summary"
                      rows={4}
                      required
                      minLength={10}
                      maxLength={2000}
                      value={oppSummary}
                      onChange={(e) => setOppSummary(e.target.value)}
                      placeholder={isEn ? "Eligibility, benefits and important details..." : "Điều kiện tham gia, quyền lợi và thông tin quan trọng..."}
                    />
                  </div>
                  <button className="btn btn-primary" type="submit" style={{ width: "100%" }} disabled={creatingOpp}>
                    <Plus size={15} />
                    {creatingOpp ? (isEn ? "Publishing..." : "Đang đăng...") : (isEn ? "Publish opportunity" : "Đăng cơ hội")}
                  </button>
                </form>
              </section>
            </div>
          )}

          {activeTab === "donate" && (
            <div className="grid two-col">
              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">
                      {isEn ? "Manual Donate & Expense Controls (+ / −)" : "Điều chỉnh Quỹ Donate (+ / −)"}
                    </h2>
                    <p className="section-subtitle">
                      {isEn
                        ? "Manually add or subtract received donations and operational expenses. All changes update /about immediately and append an immutable ledger entry."
                        : "Cộng hoặc trừ thủ công tiền đóng góp nhận được và chi phí máy chủ đã dùng. Mọi thay đổi cập nhật ngay sang trang Giới thiệu và lưu vào sổ thu chi."}
                    </p>
                  </div>
                  <Link href="/about#donate-transparency" className="btn btn-outline">
                    {isEn ? "View public board" : "Xem bảng công khai"}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                </div>

                {donateError && (
                  <div className="alert" role="status" style={{ marginBottom: 14 }}>
                    {donateError}
                  </div>
                )}

                <form onSubmit={handleDonationAdjustment}>
                  <div className="field">
                    <label>{isEn ? "Adjustment type" : "Loại thao tác (+ / −)"}</label>
                    <div className="donate-op-grid">
                      <button
                        type="button"
                        className={`donate-op-btn ${donateOperation === "add_received" ? "is-selected" : ""}`}
                        onClick={() => setDonateOperation("add_received")}
                      >
                        <strong>+ {isEn ? "Add received donation" : "Cộng tiền nhận được (+)"}</strong>
                        <span>
                          {isEn
                            ? "Increases cumulative received and current month server progress."
                            : "Tăng tổng tiền đã nhận và tiến độ máy chủ tháng hiện tại."}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`donate-op-btn ${donateOperation === "add_spent" ? "is-selected" : ""}`}
                        onClick={() => setDonateOperation("add_spent")}
                      >
                        <strong>+ {isEn ? "Record operational spending" : "Cộng chi phí đã sử dụng (+)"}</strong>
                        <span>
                          {isEn
                            ? "Increases total used funds for server, DB & maintenance."
                            : "Tăng tổng tiền đã chi cho máy chủ, cơ sở dữ liệu và vận hành."}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`donate-op-btn ${donateOperation === "subtract_received" ? "is-selected" : ""}`}
                        onClick={() => setDonateOperation("subtract_received")}
                      >
                        <strong>− {isEn ? "Subtract received total" : "Trừ tổng tiền đã nhận (−)"}</strong>
                        <span>
                          {isEn
                            ? "Corrects over-counted received donations on the total."
                            : "Điều chỉnh giảm trên tổng tiền đã nhận nếu nhập nhầm."}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`donate-op-btn ${donateOperation === "subtract_used" ? "is-selected" : ""}`}
                        onClick={() => setDonateOperation("subtract_used")}
                      >
                        <strong>− {isEn ? "Subtract used total" : "Trừ tổng tiền đã sử dụng (−)"}</strong>
                        <span>
                          {isEn
                            ? "Corrects over-counted operational expenses."
                            : "Điều chỉnh giảm trên tổng chi phí đã sử dụng."}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="donate-amount">
                      {isEn ? "Amount (VND)" : "Số tiền (VNĐ)"}
                    </label>
                    <input
                      id="donate-amount"
                      inputMode="numeric"
                      required
                      value={donateAmountInput}
                      onChange={(e) => setDonateAmountInput(e.target.value)}
                      placeholder={isEn ? "Example: 100000 or 550.000" : "Ví dụ: 100000 hoặc 550.000"}
                    />
                    <div className="toolbar" style={{ marginTop: 8, flexWrap: "wrap" }}>
                      {[20000, 50000, 100000, 200000, 550000].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className="btn btn-outline"
                          style={{ minHeight: 30, padding: "0 10px", fontSize: 12 }}
                          onClick={() => setDonateAmountInput(String(preset))}
                        >
                          {formatVnd(preset)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {donateOperation === "subtract_received" && (
                    <div className="field">
                      <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={donateApplyToMonth}
                          onChange={(e) => setDonateApplyToMonth(e.target.checked)}
                          style={{ width: "auto" }}
                        />
                        {isEn
                          ? `Also subtract from current month (${formatMonthLabel(donateSummary.activeMonthKey, "en")})`
                          : `Đồng thời trừ khỏi tiến độ ${formatMonthLabel(donateSummary.activeMonthKey, "vi")}`}
                      </label>
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="donate-note">
                      {isEn ? "Transaction note (shown in public ledger)" : "Ghi chú giao dịch (hiển thị trong sổ công khai)"}
                    </label>
                    <input
                      id="donate-note"
                      maxLength={200}
                      value={donateNoteInput}
                      onChange={(e) => setDonateNoteInput(e.target.value)}
                      placeholder={
                        isEn
                          ? "Example: MoMo donation from TDTU student / VPS & Firestore renewal"
                          : "Ví dụ: Đóng góp qua MoMo / Thanh toán VPS & hạ tầng tháng này"
                      }
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="donate-purpose">
                      {isEn ? "Purpose of donations" : "Mục đích sử dụng tiền đóng góp"}
                    </label>
                    <textarea
                      id="donate-purpose"
                      rows={2}
                      minLength={3}
                      maxLength={300}
                      value={donatePurposeInput}
                      onChange={(e) => setDonatePurposeInput(e.target.value)}
                      placeholder={isEn ? DEFAULT_DONATE_PURPOSE_EN : DEFAULT_DONATE_PURPOSE_VI}
                    />
                  </div>

                  <button
                    className="btn btn-primary"
                    type="submit"
                    style={{ width: "100%" }}
                    disabled={savingDonate}
                  >
                    {donateOperation === "subtract_received" || donateOperation === "subtract_used" ? (
                      <Minus size={15} aria-hidden="true" />
                    ) : (
                      <Plus size={15} aria-hidden="true" />
                    )}
                    {savingDonate
                      ? isEn
                        ? "Updating fund..."
                        : "Đang cập nhật quỹ..."
                      : isEn
                        ? "Apply adjustment & save ledger"
                        : "Xác nhận điều chỉnh & lưu sổ thu chi"}
                  </button>
                </form>
              </section>

              <section className="card card-pad" style={{ display: "grid", gap: 16, alignContent: "start" }}>
                <div className="panel-head" style={{ marginBottom: 0 }}>
                  <div>
                    <h2 className="section-title">
                      {isEn ? "Live fund snapshot" : "Tổng quan quỹ hiện tại"}
                    </h2>
                    <p className="section-subtitle">
                      {isEn
                        ? `${formatMonthLabel(donateSummary.activeMonthKey, "en")} · Auto-resets to 0 đ monthly`
                        : `${formatMonthLabel(donateSummary.activeMonthKey, "vi")} · Tự động reset về 0 đ mỗi đầu tháng`}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => void loadAdminData()}
                    disabled={loadingData}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    {isEn ? "Refresh" : "Làm mới"}
                  </button>
                </div>

                <div className="donate-purpose-box">
                  <Server size={18} color="var(--blue)" style={{ flex: "none", marginTop: 2 }} aria-hidden="true" />
                  <div>
                    <strong style={{ display: "block", fontSize: 13 }}>
                      {isEn ? "Purpose of donations" : "Mục đích sử dụng tiền đóng góp"}
                    </strong>
                    <p className="muted" style={{ margin: "4px 0 0", fontSize: 13, lineHeight: 1.55 }}>
                      {donateSummary.purpose || (isEn ? DEFAULT_DONATE_PURPOSE_EN : DEFAULT_DONATE_PURPOSE_VI)}
                    </p>
                  </div>
                </div>

                <div className="donate-monthly-panel">
                  <div className="donate-monthly-head">
                    <div>
                      <span className="donate-metric-label">
                        {isEn
                          ? `Monthly server & operations cost (${formatMonthLabel(donateSummary.activeMonthKey, "en")})`
                          : `Chi phí máy chủ & vận hành (${formatMonthLabel(donateSummary.activeMonthKey, "vi")})`}
                      </span>
                      <div className="donate-monthly-figures">
                        <strong>{formatVnd(donateSummary.monthlyReceivedVnd)}</strong>
                        <span>/ {formatVnd(donateSummary.monthlyTargetVnd)}</span>
                      </div>
                    </div>
                    <div className="donate-monthly-pct">
                      <strong>{donateSummary.monthlyProgressPct}%</strong>
                      <span>
                        {isEn
                          ? `${formatVnd(donateSummary.monthlyRemainingVnd)} remaining`
                          : `Còn thiếu ${formatVnd(donateSummary.monthlyRemainingVnd)}`}
                      </span>
                    </div>
                  </div>
                  <div
                    className="progress"
                    role="progressbar"
                    aria-valuenow={donateSummary.monthlyProgressPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    style={{ marginTop: 10 }}
                  >
                    <span style={{ width: `${donateSummary.monthlyProgressPct}%` }} />
                  </div>
                </div>

                <div className="donate-totals-grid">
                  <div className="donate-metric-card">
                    <span className="donate-metric-label">{isEn ? "Total received" : "Tổng đã nhận"}</span>
                    <strong className="donate-metric-value" style={{ color: "var(--green)" }}>
                      {formatVnd(donateSummary.totalReceivedVnd)}
                    </strong>
                  </div>
                  <div className="donate-metric-card">
                    <span className="donate-metric-label">{isEn ? "Total used" : "Tổng đã sử dụng"}</span>
                    <strong className="donate-metric-value" style={{ color: "var(--red)" }}>
                      {formatVnd(donateSummary.totalUsedVnd)}
                    </strong>
                  </div>
                  <div className="donate-metric-card">
                    <span className="donate-metric-label">{isEn ? "Current balance" : "Số dư quỹ"}</span>
                    <strong
                      className="donate-metric-value"
                      style={{ color: donateSummary.balanceVnd < 0 ? "var(--red)" : "var(--blue)" }}
                    >
                      {formatVnd(donateSummary.balanceVnd)}
                    </strong>
                  </div>
                </div>

                <div>
                  <h3 style={{ fontSize: 15, marginBottom: 8 }}>
                    {isEn ? `Recent adjustments (${donateLedger.length})` : `Lịch sử ghi nhận gần đây (${donateLedger.length})`}
                  </h3>
                  {donateLedger.length === 0 ? (
                    <p className="muted" style={{ fontSize: 13 }}>
                      {isEn
                        ? "No manual adjustments recorded yet."
                        : "Chưa có giao dịch điều chỉnh nào được ghi nhận."}
                    </p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>{isEn ? "Type" : "Loại"}</th>
                            <th>{isEn ? "Amount" : "Số tiền"}</th>
                            <th>{isEn ? "Note" : "Ghi chú"}</th>
                            <th>{isEn ? "Time" : "Thời gian"}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {donateLedger.map((entry) => {
                            const isSub =
                              entry.operation === "subtract_received" ||
                              entry.operation === "subtract_used";
                            const isSpent =
                              entry.operation === "add_spent" ||
                              entry.operation === "subtract_used";
                            const opLabel =
                              entry.operation === "add_received"
                                ? isEn
                                  ? "+ Received"
                                  : "+ Nhận"
                                : entry.operation === "add_spent"
                                  ? isEn
                                    ? "+ Used"
                                    : "+ Chi"
                                  : entry.operation === "subtract_received"
                                    ? isEn
                                      ? "− Received"
                                      : "− Nhận"
                                    : isEn
                                      ? "− Used"
                                      : "− Chi";
                            return (
                              <tr key={entry.id}>
                                <td>
                                  <span
                                    className={`badge ${
                                      isSpent ? "badge-red" : isSub ? "badge-blue" : "badge-green"
                                    }`}
                                  >
                                    {opLabel}
                                  </span>
                                </td>
                                <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                                  {isSub ? "−" : "+"}
                                  {formatVnd(entry.amountVnd)}
                                </td>
                                <td>{entry.note || "—"}</td>
                                <td className="muted" style={{ whiteSpace: "nowrap" }}>
                                  {entry.createdAt ? formatDate(entry.createdAt) : entry.monthKey}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}

function AdminPageFallback() {
  const { locale } = useApp();
  return <LoadingSkeleton rows={5} label={locale === "en" ? "Loading admin workspace" : "Đang tải khu vực quản trị"}/>;
}

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminPageFallback />}>
      <AdminPageInner />
    </Suspense>
  );
}
