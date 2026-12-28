"use client";

import { ChangeEvent, FormEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import {
  ArrowUpRight,
  Bold,
  BookOpen,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Coins,
  Crown,
  Eye,
  ImagePlus,
  Italic,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SafeRichText } from "@/components/ui/safe-rich-text";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { resolveAdminRole } from "@/lib/firebase/onboarding";
import { isPremiumToolPricing } from "@/lib/firebase/onboarding-helpers.mjs";
import { encodeOpportunityImageDataUrl, optimizeImageFile } from "@/lib/image-optimizer";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import {
  DEFAULT_OPPORTUNITY_INCOME_UNIT,
  OPPORTUNITY_INCOME_UNITS,
  formatOpportunityDeadlineLabel,
  formatOpportunityIncome,
  formatOpportunityMorePath,
  normalizeOpportunityImageUrl,
  parseOpportunityIncome,
  type OpportunityIncomeUnit,
} from "@/lib/opportunity-helpers.mjs";
import { logAdminAction } from "@/lib/audit-client";
import { syncSearchIndex } from "@/lib/search-client";
import {
  fetchDonationTransparency,
  purgeExpiredDonationLedger,
  recordAdminDonationAdjustment,
  type DonationLedgerItem,
} from "@/lib/donate/client";
import {
  DEFAULT_DONATE_PURPOSE_EN,
  DEFAULT_DONATE_PURPOSE_VI,
  DONATION_LEDGER_RETENTION_DAYS,
  formatMonthLabel,
  formatVnd,
  resolveEffectiveDonationSummary,
  type DonationOperation,
  type EffectiveDonationSummary,
} from "@/lib/donate/transparency-core.mjs";
import { localizeMaterialLabel } from "@/lib/materials-helpers.mjs";

const DONATE_LEDGER_PAGE_SIZE = 5;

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
  hasProtectedUrl?: boolean;
  verified?: boolean;
  status: "draft" | "published" | "archived";
  createdAt?: unknown;
};

type OpportunityRecord = {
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
  status: "draft" | "published" | "archived";
  createdAt?: unknown;
};

const TOOL_CATEGORIES = ["Học tập", "Lập trình", "AI & Tự động hóa", "Thiết kế", "Tiện ích"];
const OPP_CATEGORIES = ["Freelance", "Part-time", "Cuộc thi", "Bounty", "Học bổng", "Thực tập"];

function isSignedGcsUrl(url: string) {
  return url.includes("storage.googleapis.com") && /[?&](X-Goog-Signature|GoogleAccessId)=/.test(url);
}

function parseHttpsImageLink(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length > 2048 || /\s/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

function localizeToolCategory(value: string, isEn: boolean) {
  if (!isEn) return value;
  return ({ "Học tập": "Learning", "Lập trình": "Programming", "AI & Tự động hóa": "AI & Automation", "Thiết kế": "Design", "Tiện ích": "Utilities" } as Record<string, string>)[value] || value;
}

function localizeOpportunityCategory(value: string, isEn: boolean) {
  if (!isEn) return value;
  return ({ "Cuộc thi": "Competition", "Học bổng": "Scholarship", "Thực tập": "Internship" } as Record<string, string>)[value] || value;
}

const ADMIN_LIST_PAGE_SIZE = 50;

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function toDateInputValue(ts: unknown): string {
  if (!ts) return "";
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === "object" && ts !== null) {
    if ("toDate" in ts && typeof (ts as { toDate?: unknown }).toDate === "function") {
      date = (ts as { toDate: () => Date }).toDate();
    } else if ("seconds" in ts && typeof (ts as { seconds?: unknown }).seconds === "number") {
      date = new Date((ts as { seconds: number }).seconds * 1000);
    }
  } else if (typeof ts === "number" && Number.isFinite(ts)) {
    date = new Date(ts);
  }
  if (!date || Number.isNaN(date.getTime())) return "";
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function dateInputToTimestamp(value: string): Timestamp | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day, 23, 59, 59, 0);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return Timestamp.fromDate(parsed);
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
  const [loadingMoreTab, setLoadingMoreTab] = useState<"materials" | "tools" | "opportunities" | null>(null);
  const [hasMoreMaterials, setHasMoreMaterials] = useState(false);
  const [hasMoreTools, setHasMoreTools] = useState(false);
  const [hasMoreOpps, setHasMoreOpps] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const materialsCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const toolsCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const oppsCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const materialsOrderedRef = useRef(true);
  const toolsOrderedRef = useRef(true);
  const oppsOrderedRef = useRef(true);

  // Tool creation & editing forms
  const [toolTitle, setToolTitle] = useState("");
  const [toolCategory, setToolCategory] = useState(TOOL_CATEGORIES[0]);
  const [toolPricing, setToolPricing] = useState("Miễn phí");
  const [toolUrl, setToolUrl] = useState("");
  const [toolSummary, setToolSummary] = useState("");
  const [creatingTool, setCreatingTool] = useState(false);

  const [editingTool, setEditingTool] = useState<ToolRecord | null>(null);
  const [editToolTitle, setEditToolTitle] = useState("");
  const [editToolCategory, setEditToolCategory] = useState(TOOL_CATEGORIES[0]);
  const [editToolPricing, setEditToolPricing] = useState("Miễn phí");
  const [editToolUrl, setEditToolUrl] = useState("");
  const [editToolUrlTouched, setEditToolUrlTouched] = useState(false);
  const [clearEditToolProtectedUrl, setClearEditToolProtectedUrl] = useState(false);
  const [editToolSummary, setEditToolSummary] = useState("");
  const [editToolStatus, setEditToolStatus] = useState<ToolRecord["status"]>("published");
  const [loadingEditToolUrl, setLoadingEditToolUrl] = useState(false);
  const [savingEditTool, setSavingEditTool] = useState(false);
  const [editToolError, setEditToolError] = useState("");
  const editingToolIdRef = useRef<string | null>(null);

  // Opportunity creation/edit modal & detail preview
  const [oppModalOpen, setOppModalOpen] = useState(false);
  const [editingOppId, setEditingOppId] = useState<string | null>(null);
  const [oppTitle, setOppTitle] = useState("");
  const [oppCategory, setOppCategory] = useState(OPP_CATEGORIES[0]);
  const [oppIncomeAmount, setOppIncomeAmount] = useState("");
  const [oppIncomeUnit, setOppIncomeUnit] = useState<OpportunityIncomeUnit>(DEFAULT_OPPORTUNITY_INCOME_UNIT);
  const [oppLegacyReward, setOppLegacyReward] = useState("");
  const [oppDeadline, setOppDeadline] = useState("");
  const [oppStatus, setOppStatus] = useState<OpportunityRecord["status"]>("published");
  const [oppUrl, setOppUrl] = useState("");
  const [oppSummary, setOppSummary] = useState("");
  const [oppDetails, setOppDetails] = useState("");
  const [oppMoreDetails, setOppMoreDetails] = useState("");
  const [oppImageFile, setOppImageFile] = useState<File | null>(null);
  const [oppImageLink, setOppImageLink] = useState("");
  const [oppImagePreview, setOppImagePreview] = useState("");
  const [oppExistingImagePath, setOppExistingImagePath] = useState<string | undefined>(undefined);
  const [oppExistingImageUrl, setOppExistingImageUrl] = useState<string | undefined>(undefined);
  const [oppExistingHasUploadedMedia, setOppExistingHasUploadedMedia] = useState(false);
  const [oppRemovedExistingImage, setOppRemovedExistingImage] = useState(false);
  const [oppComposerError, setOppComposerError] = useState("");
  const [creatingOpp, setCreatingOpp] = useState(false);
  const [previewOpp, setPreviewOpp] = useState<OpportunityRecord | null>(null);
  const [previewOppImgFailed, setPreviewOppImgFailed] = useState(false);
  const oppImagePreviewRef = useRef("");
  const oppOpenBtnRef = useRef<HTMLButtonElement | null>(null);
  const oppTitleInputRef = useRef<HTMLInputElement | null>(null);
  const oppDetailsRef = useRef<HTMLTextAreaElement | null>(null);
  const oppMoreDetailsRef = useRef<HTMLTextAreaElement | null>(null);
  const oppModalWasOpenRef = useRef(false);

  // Donate transparency & manual adjustment state
  const [donateSummary, setDonateSummary] = useState<EffectiveDonationSummary>(() =>
    resolveEffectiveDonationSummary(null),
  );
  const [donateLedger, setDonateLedger] = useState<DonationLedgerItem[]>([]);
  const [donateLedgerPage, setDonateLedgerPage] = useState(1);
  const donateLedgerAnchorRef = useRef<HTMLDivElement | null>(null);
  const [donateError, setDonateError] = useState("");
  const [donateOperation, setDonateOperation] = useState<DonationOperation>("add_received");
  const [donateAmountInput, setDonateAmountInput] = useState("");
  const [donateNoteInput, setDonateNoteInput] = useState("");
  const [donatePurposeInput, setDonatePurposeInput] = useState(DEFAULT_DONATE_PURPOSE_VI);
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

  const signOpportunityRows = useCallback(async (oppRows: OpportunityRecord[]) => {
    let signedOppRows = oppRows;
    const oppIdsToSign = oppRows.filter((item) => item.imagePath || item.imageUrl).map((item) => item.id);
    if (user && oppIdsToSign.length > 0) {
      try {
        if (await isFirebaseAdminAvailable()) {
          let token = await user.getIdToken();
          let refreshedToken = false;
          const signedMap = new Map<string, string>();
          for (let offset = 0; offset < oppIdsToSign.length; offset += 30) {
            const chunk = oppIdsToSign.slice(offset, offset + 30);
            let signRes = await fetch("/api/media/sign", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ opportunityIds: chunk }),
              cache: "no-store",
            });
            if ((signRes.status === 401 || signRes.status === 403) && !refreshedToken) {
              refreshedToken = true;
              token = await user.getIdToken(true);
              signRes = await fetch("/api/media/sign", {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify({ opportunityIds: chunk }),
                cache: "no-store",
              });
            }
            if (signRes.ok) {
              const signPayload = (await signRes.json()) as {
                signedOpportunities?: Array<{ opportunityId: string; signedUrl: string }>;
              };
              for (const entry of signPayload.signedOpportunities || []) {
                signedMap.set(entry.opportunityId, entry.signedUrl);
              }
            }
          }
          signedOppRows = oppRows.map((item) => {
            const signedUrl = signedMap.get(item.id);
            if (signedUrl) return { ...item, imageUrl: signedUrl };
            if (item.imageUrl && item.imageUrl.startsWith("https://") && !isSignedGcsUrl(item.imageUrl)) return item;
            return { ...item, imageUrl: undefined };
          });
        }
      } catch {
        signedOppRows = oppRows.map((item) =>
          item.imageUrl && item.imageUrl.startsWith("https://") && !isSignedGcsUrl(item.imageUrl)
            ? item
            : { ...item, imageUrl: undefined },
        );
      }
    }
    return signedOppRows;
  }, [user]);

  const loadAdminData = useCallback(async () => {
    if (!db || !hasAdminAccess || checkingRole) return;
    await Promise.resolve();
    setLoadingData(true);
    setLoadError("");
    setError("");
    materialsCursorRef.current = null;
    toolsCursorRef.current = null;
    oppsCursorRef.current = null;
    setHasMoreMaterials(false);
    setHasMoreTools(false);
    setHasMoreOpps(false);
    try {
      const fetchList = async <T extends { createdAt?: unknown }>(name: string) => {
        try {
          const snap = await getDocs(
            query(collection(db!, name), orderBy("createdAt", "desc"), limit(ADMIN_LIST_PAGE_SIZE)),
          );
          return {
            rows: snap.docs.map((d) => ({ id: d.id, ...d.data() } as T & { id: string })),
            lastDoc: snap.docs[snap.docs.length - 1] ?? null,
            ordered: true,
            hasMore: snap.docs.length === ADMIN_LIST_PAGE_SIZE,
          };
        } catch (indexErr) {
          const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
          if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
            const snap = await getDocs(query(collection(db!, name), limit(ADMIN_LIST_PAGE_SIZE)));
            return {
              rows: snap.docs
                .map((d) => ({ id: d.id, ...d.data() } as T & { id: string }))
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
              lastDoc: null,
              ordered: false,
              hasMore: false,
            };
          }
          throw indexErr;
        }
      };

      const [matResult, toolResult, oppResult, donateResult] = await Promise.all([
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
      const signedOppRows = await signOpportunityRows(oppResult.rows);
      materialsCursorRef.current = matResult.lastDoc;
      toolsCursorRef.current = toolResult.lastDoc;
      oppsCursorRef.current = oppResult.lastDoc;
      materialsOrderedRef.current = matResult.ordered;
      toolsOrderedRef.current = toolResult.ordered;
      oppsOrderedRef.current = oppResult.ordered;
      setHasMoreMaterials(matResult.hasMore);
      setHasMoreTools(toolResult.hasMore);
      setHasMoreOpps(oppResult.hasMore);
      setMaterials(matResult.rows);
      setTools(toolResult.rows);
      setOpportunities(signedOppRows);
      const legacyPremiumTools = toolResult.rows.filter(
        (item) =>
          item.status !== "archived"
          && isPremiumToolPricing(item.pricing)
          && Boolean(safeExternalUrl(item.sourceUrl)),
      );
      if (legacyPremiumTools.length > 0 && db) {
        const database = db;
        void (async () => {
          try {
            const batch = writeBatch(database);
            const migratedIds = new Set<string>();
            for (const item of legacyPremiumTools.slice(0, 20)) {
              const validUrl = safeExternalUrl(item.sourceUrl);
              if (!validUrl) continue;
              batch.set(doc(database, "premiumToolLinks", item.id), {
                sourceUrl: validUrl,
                updatedAt: serverTimestamp(),
              });
              batch.update(doc(database, "tools", item.id), {
                sourceUrl: deleteField(),
                hasProtectedUrl: true,
                updatedAt: serverTimestamp(),
              });
              migratedIds.add(item.id);
            }
            if (migratedIds.size === 0) return;
            await batch.commit();
            setTools((prev) =>
              prev.map((row) =>
                migratedIds.has(row.id)
                  ? { ...row, sourceUrl: undefined, hasProtectedUrl: true }
                  : row,
              ),
            );
            await logAdminAction(
              "tool.migrate_premium_links",
              "tool",
              Array.from(migratedIds).join(",").slice(0, 120),
              `Moved ${migratedIds.size} legacy Premium tool link(s) to protected storage.`,
            );
            setMessage(
              isEnRef.current
                ? `Automatically protected ${migratedIds.size} legacy Premium tool link(s).`
                : `Đã tự động ẩn liên kết cho ${migratedIds.size} Tool Premium cũ vào vùng bảo vệ.`,
            );
          } catch {
            // Admin can still open Edit -> Save manually if batch migration fails.
          }
        })();
      }
      if (donateResult) {
        setDonateSummary(donateResult.summary);
        setDonateLedger(donateResult.ledger);
        setDonateLedgerPage(1);
        setDonatePurposeInput(donateResult.summary.purpose);
        setDonateError("");
        void purgeExpiredDonationLedger();
      }
    } catch (err) {
      setLoadError(isEnRef.current ? "Unable to load admin data from Firestore." : "Không thể tải dữ liệu quản trị từ Firestore.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.LIST, "materials");
      }
    } finally {
      setLoadingData(false);
    }
  }, [hasAdminAccess, checkingRole, signOpportunityRows]);

  const loadMoreCollection = useCallback(
    async (colName: "materials" | "tools" | "opportunities") => {
      if (!db || !hasAdminAccess || loadingMoreTab) return;
      const cursor =
        colName === "materials"
          ? materialsCursorRef.current
          : colName === "tools"
            ? toolsCursorRef.current
            : oppsCursorRef.current;
      const ordered =
        colName === "materials"
          ? materialsOrderedRef.current
          : colName === "tools"
            ? toolsOrderedRef.current
            : oppsOrderedRef.current;
      if (!cursor || !ordered) return;

      setLoadingMoreTab(colName);
      setError("");
      try {
        const snap = await getDocs(
          query(
            collection(db, colName),
            orderBy("createdAt", "desc"),
            startAfter(cursor),
            limit(ADMIN_LIST_PAGE_SIZE),
          ),
        );
        const nextCursor = snap.docs[snap.docs.length - 1] ?? cursor;
        const nextHasMore = snap.docs.length === ADMIN_LIST_PAGE_SIZE;

        if (colName === "materials") {
          materialsCursorRef.current = nextCursor;
          setHasMoreMaterials(nextHasMore);
          const nextRows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MaterialRecord));
          if (nextRows.length > 0) {
            setMaterials((prev) => {
              const seen = new Set(prev.map((x) => x.id));
              const appended = nextRows.filter((x) => !seen.has(x.id));
              return appended.length > 0 ? [...prev, ...appended] : prev;
            });
          }
        } else if (colName === "tools") {
          toolsCursorRef.current = nextCursor;
          setHasMoreTools(nextHasMore);
          const nextRows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ToolRecord));
          if (nextRows.length > 0) {
            setTools((prev) => {
              const seen = new Set(prev.map((x) => x.id));
              const appended = nextRows.filter((x) => !seen.has(x.id));
              return appended.length > 0 ? [...prev, ...appended] : prev;
            });
          }
        } else {
          oppsCursorRef.current = nextCursor;
          setHasMoreOpps(nextHasMore);
          const rawRows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as OpportunityRecord));
          const signedRows = await signOpportunityRows(rawRows);
          if (signedRows.length > 0) {
            setOpportunities((prev) => {
              const seen = new Set(prev.map((x) => x.id));
              const appended = signedRows.filter((x) => !seen.has(x.id));
              return appended.length > 0 ? [...prev, ...appended] : prev;
            });
          }
        }
      } catch {
        setError(isEnRef.current ? "Unable to load more items." : "Không thể tải thêm mục.");
      } finally {
        setLoadingMoreTab(null);
      }
    },
    [hasAdminAccess, loadingMoreTab, signOpportunityRows],
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAdminData();
    });
    return () => { active = false; };
  }, [loadAdminData]);

  useEffect(() => {
    return () => {
      if (oppImagePreviewRef.current) URL.revokeObjectURL(oppImagePreviewRef.current);
    };
  }, []);

  useEffect(() => {
    if (oppModalOpen) {
      oppModalWasOpenRef.current = true;
      const frame = window.requestAnimationFrame(() => oppTitleInputRef.current?.focus());
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape" && !creatingOpp) {
          setEditingOppId(null);
          setOppModalOpen(false);
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.cancelAnimationFrame(frame);
        window.removeEventListener("keydown", onKeyDown);
      };
    }
    if (oppModalWasOpenRef.current) {
      oppModalWasOpenRef.current = false;
      window.requestAnimationFrame(() => oppOpenBtnRef.current?.focus());
    }
  }, [oppModalOpen, creatingOpp]);

  useEffect(() => {
    if (!previewOpp) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewOpp(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewOpp]);

  useEffect(() => {
    if (!editingTool) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !savingEditTool) {
        editingToolIdRef.current = null;
        setEditingTool(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingTool, savingEditTool]);

  async function moderateMaterial(item: MaterialRecord, nextStatus: MaterialStatus) {
    if (!db) return;
    setBusyId(item.id);
    setError("");
    setMessage("");
    const note = (reviewNotes[item.id] ?? "").trim().slice(0, 500);
    try {
      let moderatedByServer = false;
      if (user && (await isFirebaseAdminAvailable())) {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/materials/status", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ id: item.id, status: nextStatus, reviewNote: note }),
          cache: "no-store",
        });
        if (res.ok) {
          moderatedByServer = true;
        } else if (res.status !== 503) {
          const payload = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(payload.message || (isEn ? "Unable to update the material status." : "Không thể cập nhật trạng thái tài liệu."));
        }
      }
      if (!moderatedByServer) {
        await updateDoc(doc(db, "materials", item.id), {
          status: nextStatus,
          ...(note ? { reviewNote: note } : {}),
          updatedAt: serverTimestamp(),
        });
        if (nextStatus === "published" && user) void syncSearchIndex(user, "materials", item.id).catch(() => setError(isEn ? "Material approved, but its search index has not updated yet." : "Tài liệu đã duyệt nhưng chỉ mục tìm kiếm chưa cập nhật."));
        await logAdminAction(`material.${nextStatus}`, "material", item.id, `Changed material status: ${item.title}`);
      }
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === item.id ? { ...m, status: nextStatus, ...(note ? { reviewNote: note } : {}) } : m,
        ),
      );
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
    const targetOppImagePath = colName === "opportunities" ? opportunities.find((x) => x.id === id)?.imagePath : undefined;
    try {
      let deletedByServer = false;
      if (colName === "tools" && user && (await isFirebaseAdminAvailable())) {
        const token = await user.getIdToken();
        const res = await fetch(`/api/admin/tools?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (res.ok) {
          deletedByServer = true;
        } else if (res.status !== 503) {
          const payload = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(payload.message || (isEn ? "Unable to delete this tool." : "Không thể xóa công cụ này."));
        }
      }

      if (!deletedByServer) {
        if (colName === "tools") {
          const batch = writeBatch(db);
          batch.delete(doc(db, "tools", id));
          batch.delete(doc(db, "premiumToolLinks", id));
          await batch.commit();
        } else if (colName === "opportunities") {
          const batch = writeBatch(db);
          batch.delete(doc(db, "opportunities", id));
          batch.delete(doc(db, "opportunityMedia", id));
          await batch.commit();
        } else {
          await deleteDoc(doc(db, colName, id));
        }
      }

      if (targetOppImagePath && user) {
        try {
          const token = await user.getIdToken();
          await fetch("/api/media/upload", {
            method: "DELETE",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ path: targetOppImagePath }),
            cache: "no-store",
          });
        } catch { /* best-effort image cleanup */ }
      }
      if (colName === "materials") setMaterials((prev) => prev.filter((x) => x.id !== id));
      if (colName === "tools") setTools((prev) => prev.filter((x) => x.id !== id));
      if (colName === "opportunities") {
        setOpportunities((prev) => prev.filter((x) => x.id !== id));
        setPreviewOpp((current) => (current?.id === id ? null : current));
      }
      if (!deletedByServer) {
        const entityType = colName === "opportunities" ? "opportunity" : colName === "materials" ? "material" : "tool";
        await logAdminAction(`${colName}.delete`, entityType, id, `Deleted ${colName}: ${titleText}`);
      }
      setMessage(isEn ? `Deleted "${titleText}".` : `Đã xóa "${titleText}".`);
    } catch (err) {
      setError(
        err instanceof Error && err.message && !/permission|insufficient/i.test(err.message)
          ? err.message
          : (isEn ? "Unable to delete this item." : "Không thể xóa mục này."),
      );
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
      let createdByServer: ToolRecord | null = null;
      if (user && (await isFirebaseAdminAvailable())) {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/tools", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            title: cleanTitle,
            summary: cleanSummary,
            category: cleanCategory,
            pricing: cleanPricing,
            sourceUrl: validUrl || "",
            status: "published",
          }),
          cache: "no-store",
        });
        if (res.ok) {
          const payload = (await res.json()) as { tool?: ToolRecord };
          if (payload.tool) {
            createdByServer = { ...payload.tool, createdAt: new Date() };
          }
        } else if (res.status !== 503) {
          const payload = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(payload.message || (isEn ? "Unable to create the tool." : "Không thể tạo tool mới."));
        }
      }

      if (createdByServer) {
        setTools((prev) => [createdByServer!, ...prev]);
      } else {
        const isPremium = isPremiumToolPricing(cleanPricing);
        const hasProtectedUrl = isPremium && Boolean(validUrl);
        const toolRef = doc(collection(db, "tools"));
        const batch = writeBatch(db);
        batch.set(toolRef, {
          title: cleanTitle,
          summary: cleanSummary,
          category: cleanCategory,
          ...(cleanPricing ? { pricing: cleanPricing } : {}),
          ...(!isPremium && validUrl ? { sourceUrl: validUrl } : {}),
          hasProtectedUrl,
          verified: true,
          status: "published",
          createdAt: serverTimestamp(),
        });
        if (hasProtectedUrl && validUrl) {
          batch.set(doc(db, "premiumToolLinks", toolRef.id), {
            sourceUrl: validUrl,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        void syncSearchIndex(user, "tools", toolRef.id).catch(() => setError(isEn ? "Tool created, but its search index has not updated yet." : "Tool đã tạo nhưng chỉ mục tìm kiếm chưa cập nhật."));
        setTools((prev) => [
          {
            id: toolRef.id,
            title: cleanTitle,
            summary: cleanSummary,
            category: cleanCategory,
            ...(cleanPricing ? { pricing: cleanPricing } : {}),
            ...(!isPremium && validUrl ? { sourceUrl: validUrl } : {}),
            hasProtectedUrl,
            verified: true,
            status: "published",
            createdAt: new Date(),
          },
          ...prev,
        ]);
        await logAdminAction("tool.create", "tool", toolRef.id, `Created tool: ${cleanTitle}`);
      }
      setToolTitle("");
      setToolPricing("Miễn phí");
      setToolUrl("");
      setToolSummary("");
      setMessage(isEn ? `Published tool "${cleanTitle}".` : `Đã đăng tool "${cleanTitle}" lên trang Tool.`);
    } catch (err) {
      setError(
        err instanceof Error && err.message && !/permission|insufficient/i.test(err.message)
          ? err.message
          : (isEn ? "Unable to create the tool." : "Không thể tạo tool mới."),
      );
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.CREATE, "tools");
      }
    } finally {
      setCreatingTool(false);
    }
  }

  function openEditTool(item: ToolRecord) {
    editingToolIdRef.current = item.id;
    setEditToolError("");
    setEditingTool(item);
    setEditToolTitle(item.title);
    setEditToolCategory(TOOL_CATEGORIES.includes(item.category) ? item.category : TOOL_CATEGORIES[0]);
    setEditToolPricing(isPremiumToolPricing(item.pricing) ? "Premium" : "Miễn phí");
    setEditToolUrl(item.sourceUrl || "");
    setEditToolUrlTouched(false);
    setClearEditToolProtectedUrl(false);
    setEditToolSummary(item.summary);
    setEditToolStatus(item.status);
    setLoadingEditToolUrl(false);

    if (!item.sourceUrl && (item.hasProtectedUrl || isPremiumToolPricing(item.pricing)) && user) {
      setLoadingEditToolUrl(true);
      void (async () => {
        try {
          if (await isFirebaseAdminAvailable()) {
            const token = await user.getIdToken();
            const res = await fetch(`/api/admin/tools?id=${encodeURIComponent(item.id)}`, {
              headers: { Authorization: `Bearer ${token}` },
              cache: "no-store",
            });
            if (res.ok) {
              const data = (await res.json()) as { sourceUrl?: string };
              if (editingToolIdRef.current === item.id && data.sourceUrl) {
                setEditToolUrl(data.sourceUrl);
                return;
              }
            }
          }
          if (db) {
            const linkSnap = await getDoc(doc(db, "premiumToolLinks", item.id));
            const protectedUrl = linkSnap.exists() ? safeExternalUrl(linkSnap.data()?.sourceUrl) : null;
            if (editingToolIdRef.current === item.id && protectedUrl) {
              setEditToolUrl(protectedUrl);
            }
          }
        } catch {
          // Non-fatal; admin can re-enter URL if unavailable.
        } finally {
          if (editingToolIdRef.current === item.id) {
            setLoadingEditToolUrl(false);
          }
        }
      })();
    }
  }

  async function saveEditTool(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !editingTool) return;
    setEditToolError("");
    setError("");
    setMessage("");

    const cleanTitle = editToolTitle.trim().slice(0, 160);
    const cleanSummary = editToolSummary.trim().slice(0, 2000);
    const cleanCategory = editToolCategory.trim().slice(0, 60);
    const cleanPricing = editToolPricing.trim().slice(0, 120);
    const rawUrl = editToolUrl.trim();
    const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;

    if (cleanTitle.length < 3 || cleanSummary.length < 10) {
      setEditToolError(isEn ? "Tool name must contain at least 3 characters and description at least 10 characters." : "Tên tool cần ít nhất 3 ký tự và mô tả ít nhất 10 ký tự.");
      return;
    }
    if (rawUrl && !validUrl) {
      setEditToolError(isEn ? "Tool URL must start with https:// or http://." : "URL công cụ phải bắt đầu bằng https:// hoặc http://.");
      return;
    }

    setSavingEditTool(true);
    try {
      const isPremium = isPremiumToolPricing(cleanPricing);
      const shouldPreserveProtectedUrl =
        isPremium
        && Boolean(editingTool.hasProtectedUrl)
        && !clearEditToolProtectedUrl
        && !validUrl;
      const shouldSendSourceUrl = Boolean(validUrl) || (!isPremium && editToolUrlTouched) || clearEditToolProtectedUrl;

      let updatedByServer: ToolRecord | null = null;
      if (user && (await isFirebaseAdminAvailable())) {
        const token = await user.getIdToken();
        const requestBody: Record<string, unknown> = {
          id: editingTool.id,
          title: cleanTitle,
          summary: cleanSummary,
          category: cleanCategory,
          pricing: cleanPricing,
          status: editToolStatus,
        };
        if (shouldSendSourceUrl && !clearEditToolProtectedUrl) {
          requestBody.sourceUrl = validUrl || "";
        }
        if (clearEditToolProtectedUrl) {
          requestBody.clearProtectedUrl = true;
        }
        const res = await fetch("/api/admin/tools", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify(requestBody),
          cache: "no-store",
        });
        if (res.ok) {
          const payload = (await res.json()) as { tool?: ToolRecord };
          if (payload.tool) updatedByServer = payload.tool;
        } else if (res.status !== 503) {
          const payload = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(payload.message || (isEn ? "Unable to update this tool." : "Không thể cập nhật Tool."));
        }
      }

      if (updatedByServer) {
        setTools((prev) =>
          prev.map((row) => (row.id === editingTool.id ? { ...row, ...updatedByServer } : row)),
        );
      } else {
        const hasProtectedUrl = isPremium && (Boolean(validUrl) || shouldPreserveProtectedUrl);
        const batch = writeBatch(db);
        batch.update(doc(db, "tools", editingTool.id), {
          title: cleanTitle,
          summary: cleanSummary,
          category: cleanCategory,
          pricing: cleanPricing ? cleanPricing : deleteField(),
          sourceUrl: !isPremium && validUrl ? validUrl : deleteField(),
          hasProtectedUrl,
          status: editToolStatus,
          updatedAt: serverTimestamp(),
        });
        if (isPremium && validUrl) {
          batch.set(doc(db, "premiumToolLinks", editingTool.id), {
            sourceUrl: validUrl,
            updatedAt: serverTimestamp(),
          });
        } else if (!isPremium || clearEditToolProtectedUrl) {
          batch.delete(doc(db, "premiumToolLinks", editingTool.id));
        }
        await batch.commit();
        if (editToolStatus === "published" && user) {
          void syncSearchIndex(user, "tools", editingTool.id).catch(() =>
            setError(isEn ? "Tool updated, but search index has not updated yet." : "Tool đã cập nhật nhưng chỉ mục tìm kiếm chưa cập nhật."),
          );
        }
        setTools((prev) =>
          prev.map((row) =>
            row.id === editingTool.id
              ? {
                  ...row,
                  title: cleanTitle,
                  summary: cleanSummary,
                  category: cleanCategory,
                  pricing: cleanPricing || undefined,
                  sourceUrl: !isPremium && validUrl ? validUrl : undefined,
                  hasProtectedUrl,
                  status: editToolStatus,
                }
              : row,
          ),
        );
        await logAdminAction("tool.update", "tool", editingTool.id, `Updated tool: ${cleanTitle}`);
      }
      editingToolIdRef.current = null;
      setEditingTool(null);
      setMessage(isEn ? `Updated tool "${cleanTitle}".` : `Đã cập nhật Tool "${cleanTitle}".`);
    } catch (err) {
      setEditToolError(
        err instanceof Error && err.message && !/permission|insufficient/i.test(err.message)
          ? err.message
          : (isEn ? "Unable to update this tool." : "Không thể cập nhật Tool này."),
      );
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.UPDATE, `tools/${editingTool.id}`);
      }
    } finally {
      setSavingEditTool(false);
    }
  }

  function clearOppPreviewUrl() {
    if (oppImagePreviewRef.current) {
      URL.revokeObjectURL(oppImagePreviewRef.current);
      oppImagePreviewRef.current = "";
    }
    setOppImagePreview("");
  }

  function resetOppModal() {
    clearOppPreviewUrl();
    setEditingOppId(null);
    setOppTitle("");
    setOppCategory(OPP_CATEGORIES[0]);
    setOppIncomeAmount("");
    setOppIncomeUnit(DEFAULT_OPPORTUNITY_INCOME_UNIT);
    setOppLegacyReward("");
    setOppDeadline("");
    setOppStatus("published");
    setOppUrl("");
    setOppSummary("");
    setOppDetails("");
    setOppMoreDetails("");
    setOppImageFile(null);
    setOppImageLink("");
    setOppExistingImagePath(undefined);
    setOppExistingImageUrl(undefined);
    setOppExistingHasUploadedMedia(false);
    setOppRemovedExistingImage(false);
    setOppComposerError("");
    setOppModalOpen(false);
  }

  function openCreateOpportunity() {
    resetOppModal();
    setOppModalOpen(true);
  }

  function loadOpportunityMediaForAdmin(oppId: string, onLoaded: (dataUrl: string) => void, onMissing?: () => void) {
    if (!db) {
      onMissing?.();
      return;
    }
    void getDoc(doc(db, "opportunityMedia", oppId))
      .then((snap) => {
        if (!snap.exists()) {
          onMissing?.();
          return;
        }
        const dataUrl = snap.data()?.imageDataUrl;
        if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/")) {
          onLoaded(dataUrl);
          return;
        }
        onMissing?.();
      })
      .catch(() => {
        onMissing?.();
      });
  }

  function openEditOpportunity(item: OpportunityRecord) {
    clearOppPreviewUrl();
    setEditingOppId(item.id);
    setOppTitle(item.title);
    setOppCategory(OPP_CATEGORIES.includes(item.category) ? item.category : OPP_CATEGORIES[0]);
    const parsedIncome = parseOpportunityIncome(item.reward);
    if (parsedIncome) {
      setOppIncomeAmount(parsedIncome.amount);
      setOppIncomeUnit(parsedIncome.unit);
      setOppLegacyReward("");
    } else {
      setOppIncomeAmount("");
      setOppIncomeUnit(DEFAULT_OPPORTUNITY_INCOME_UNIT);
      setOppLegacyReward(item.reward || "");
    }
    setOppDeadline(toDateInputValue(item.deadline));
    setOppStatus(item.status || "published");
    setOppUrl(item.sourceUrl || "");
    setOppSummary(item.summary);
    setOppDetails(item.details || "");
    setOppMoreDetails(item.moreDetails || "");
    setOppImageFile(null);
    const hasUploadedPath = Boolean(item.imagePath);
    const hasFallbackMedia = Boolean(item.hasUploadedMedia);
    setOppExistingImagePath(item.imagePath);
    setOppExistingImageUrl(item.imageUrl);
    setOppExistingHasUploadedMedia(hasFallbackMedia);
    setOppImageLink(
      !hasUploadedPath && !hasFallbackMedia && item.imageUrl && !isSignedGcsUrl(item.imageUrl) && !item.imageUrl.startsWith("data:image/")
        ? item.imageUrl
        : "",
    );
    setOppRemovedExistingImage(false);
    setOppComposerError("");
    setOppModalOpen(true);

    if (hasFallbackMedia && (!item.imageUrl || !item.imageUrl.startsWith("data:image/"))) {
      loadOpportunityMediaForAdmin(item.id, (dataUrl) => {
        setOppExistingImageUrl(dataUrl);
        setOpportunities((prev) => prev.map((row) => (row.id === item.id ? { ...row, imageUrl: dataUrl } : row)));
      });
    }
  }

  function applyOppFormat(target: "details" | "moreDetails", tag: "b" | "i") {
    const isMore = target === "moreDetails";
    const textarea = isMore ? oppMoreDetailsRef.current : oppDetailsRef.current;
    const currentValue = isMore ? oppMoreDetails : oppDetails;
    const setValue = isMore ? setOppMoreDetails : setOppDetails;
    const maxLen = isMore ? 12000 : 8000;
    const sample = tag === "b" ? (isEn ? "bold text" : "chữ đậm") : (isEn ? "italic text" : "chữ nghiêng");
    if (!textarea) {
      setValue((current) => `${current}${current ? " " : ""}<${tag}>${sample}</${tag}>`.slice(0, maxLen));
      return;
    }
    const start = textarea.selectionStart ?? currentValue.length;
    const end = textarea.selectionEnd ?? currentValue.length;
    const selected = currentValue.slice(start, end) || sample;
    const wrapped = `<${tag}>${selected}</${tag}>`;
    const next = `${currentValue.slice(0, start)}${wrapped}${currentValue.slice(end)}`.slice(0, maxLen);
    setValue(next);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const innerStart = start + tag.length + 2;
      textarea.setSelectionRange(innerStart, innerStart + selected.length);
    });
  }

  function onChooseOppImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type.toLowerCase())) {
      setOppComposerError(isEn ? "Only JPG, PNG or WebP images are supported." : "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setOppComposerError(isEn ? "Image size must not exceed 4 MB." : "Ảnh không được vượt quá 4 MB.");
      return;
    }
    setOppComposerError("");
    void optimizeImageFile(file, 1600, 0.82)
      .catch(() => file)
      .then((chosen) => {
        clearOppPreviewUrl();
        const url = URL.createObjectURL(chosen);
        oppImagePreviewRef.current = url;
        setOppImageFile(chosen);
        setOppImageLink("");
        setOppRemovedExistingImage(false);
        setOppImagePreview(url);
      });
  }

  async function saveOpportunity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !user) return;
    setError("");
    setMessage("");
    setOppComposerError("");

    const isEditing = Boolean(editingOppId);
    const cleanTitle = oppTitle.trim().slice(0, 160);
    const cleanSummary = oppSummary.trim().slice(0, 2000);
    const cleanDetails = oppDetails.trim().slice(0, 8000);
    const cleanMoreDetails = oppMoreDetails.trim().slice(0, 12000);
    const cleanCategory = oppCategory.trim().slice(0, 60);
    const formattedIncome = formatOpportunityIncome(oppIncomeAmount, oppIncomeUnit);
    if (oppIncomeAmount.trim() && !formattedIncome) {
      setOppComposerError(
        isEn
          ? "Income must be a positive number (e.g. 32, 4000, or 2.5)."
          : "Tiền thu nhập phải là số dương hợp lệ (ví dụ: 32, 4000 hoặc 2.5).",
      );
      return;
    }
    const cleanReward = (formattedIncome || oppLegacyReward).trim().slice(0, 120);
    const deadlineTimestamp = dateInputToTimestamp(oppDeadline);
    if (oppDeadline.trim() && !deadlineTimestamp) {
      setOppComposerError(isEn ? "Please choose a valid deadline date." : "Vui lòng chọn ngày hạn nộp hợp lệ.");
      return;
    }
    const rawUrl = oppUrl.trim();
    const validUrl = rawUrl ? safeExternalUrl(rawUrl) : null;
    const rawParsedImageLink = oppImageFile ? "" : parseHttpsImageLink(oppImageLink);
    const parsedImageLink =
      rawParsedImageLink && rawParsedImageLink.length > 0
        ? (normalizeOpportunityImageUrl(rawParsedImageLink) ?? null)
        : rawParsedImageLink;

    if (cleanTitle.length < 3 || cleanSummary.length < 10) {
      setOppComposerError(
        isEn
          ? "Opportunity title must contain at least 3 characters and brief description at least 10 characters."
          : "Tiêu đề cơ hội cần ít nhất 3 ký tự và mô tả sơ cần ít nhất 10 ký tự.",
      );
      return;
    }
    if (rawUrl && !validUrl) {
      setOppComposerError(isEn ? "Opportunity URL must start with https:// or http://." : "URL cơ hội phải bắt đầu bằng https:// hoặc http://.");
      return;
    }
    if (parsedImageLink === null) {
      setOppComposerError(
        isEn
          ? "Image link must be a valid https:// URL (max 2048 characters)."
          : "Liên kết ảnh phải bắt đầu bằng https:// và hợp lệ (tối đa 2048 ký tự).",
      );
      return;
    }

    setCreatingOpp(true);
    let uploadedPath: string | null = null;
    let fallbackInlineDataUrl: string | null = null;
    let displayImageUrl: string | undefined = parsedImageLink || undefined;
    try {
      if (oppImageFile) {
        const useServerApi = await isFirebaseAdminAvailable();
        let uploadResponse: Response | null = null;
        if (useServerApi) {
          const token = await user.getIdToken();
          const form = new FormData();
          form.append("purpose", "opportunity");
          form.append("file", oppImageFile);
          uploadResponse = await fetch("/api/media/upload", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: form,
            cache: "no-store",
          });
        }
        if (!uploadResponse || uploadResponse.status === 503) {
          fallbackInlineDataUrl = await encodeOpportunityImageDataUrl(oppImageFile);
          displayImageUrl = fallbackInlineDataUrl;
        } else {
          const uploaded = (await uploadResponse.json()) as { path?: string; signedUrl?: string; message?: string };
          if (!uploadResponse.ok || !uploaded.path || !uploaded.signedUrl) {
            throw new Error(uploaded.message || (isEn ? "Image upload failed." : "Không tải được ảnh lên."));
          }
          uploadedPath = uploaded.path;
          displayImageUrl = uploaded.signedUrl;
        }
      }

      const safeImagePath =
        uploadedPath && /^opportunity-images\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/.test(uploadedPath)
          ? uploadedPath
          : undefined;
      const safeImageUrl =
        parsedImageLink && displayImageUrl && displayImageUrl.startsWith("https://") && displayImageUrl.length <= 2048
          ? displayImageUrl
          : undefined;

      if (isEditing && editingOppId) {
        const keepExistingPath = Boolean(
          !oppImageFile &&
          !safeImageUrl &&
          !oppRemovedExistingImage &&
          oppExistingImagePath &&
          /^opportunity-images\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/.test(oppExistingImagePath),
        );
        const keepExistingFallbackMedia = Boolean(
          !oppImageFile &&
          !safeImageUrl &&
          !oppRemovedExistingImage &&
          !keepExistingPath &&
          oppExistingHasUploadedMedia,
        );
        const nextImagePath = safeImagePath ?? (keepExistingPath ? oppExistingImagePath : undefined);
        const nextHasUploadedMedia = Boolean(fallbackInlineDataUrl || keepExistingFallbackMedia);
        const nextDisplayImageUrl = safeImagePath || fallbackInlineDataUrl
          ? displayImageUrl
          : safeImageUrl
            ? safeImageUrl
            : keepExistingPath || keepExistingFallbackMedia
              ? oppExistingImageUrl
              : undefined;

        const batch = writeBatch(db);
        batch.update(doc(db, "opportunities", editingOppId), {
          title: cleanTitle,
          summary: cleanSummary,
          details: cleanDetails ? cleanDetails : deleteField(),
          moreDetails: cleanMoreDetails ? cleanMoreDetails : deleteField(),
          category: cleanCategory,
          reward: cleanReward ? cleanReward : deleteField(),
          deadline: deadlineTimestamp ? deadlineTimestamp : deleteField(),
          sourceUrl: validUrl ? validUrl : deleteField(),
          imagePath: nextImagePath ? nextImagePath : deleteField(),
          imageUrl: safeImageUrl ? safeImageUrl : deleteField(),
          hasUploadedMedia: nextHasUploadedMedia ? true : deleteField(),
          status: oppStatus,
          updatedAt: serverTimestamp(),
        });
        if (fallbackInlineDataUrl) {
          batch.set(doc(db, "opportunityMedia", editingOppId), {
            imageDataUrl: fallbackInlineDataUrl,
            updatedAt: serverTimestamp(),
          });
        } else if (oppExistingHasUploadedMedia && !keepExistingFallbackMedia) {
          batch.delete(doc(db, "opportunityMedia", editingOppId));
        }
        await batch.commit();

        const shouldDeletePreviousGcsImage = Boolean(
          oppExistingImagePath &&
          oppExistingImagePath !== nextImagePath,
        );
        if (shouldDeletePreviousGcsImage && oppExistingImagePath) {
          try {
            const token = await user.getIdToken();
            await fetch("/api/media/upload", {
              method: "DELETE",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ path: oppExistingImagePath }),
              cache: "no-store",
            });
          } catch { /* best-effort old image cleanup */ }
        }

        if (oppStatus === "published") {
          void syncSearchIndex(user, "opportunities", editingOppId).catch(() =>
            setError(
              isEn
                ? "Opportunity updated, but its search index has not updated yet."
                : "Cơ hội đã cập nhật nhưng chỉ mục tìm kiếm chưa cập nhật.",
            ),
          );
        }

        setOpportunities((prev) =>
          prev.map((row) =>
            row.id === editingOppId
              ? {
                  ...row,
                  title: cleanTitle,
                  summary: cleanSummary,
                  details: cleanDetails || undefined,
                  moreDetails: cleanMoreDetails || undefined,
                  category: cleanCategory,
                  reward: cleanReward || undefined,
                  deadline: deadlineTimestamp || undefined,
                  sourceUrl: validUrl || undefined,
                  imagePath: nextImagePath,
                  imageUrl: nextDisplayImageUrl,
                  hasUploadedMedia: nextHasUploadedMedia || undefined,
                  status: oppStatus,
                }
              : row,
          ),
        );
        await logAdminAction("opportunity.update", "opportunity", editingOppId, `Updated opportunity: ${cleanTitle}`);
        setMessage(isEn ? `Updated opportunity "${cleanTitle}".` : `Đã cập nhật cơ hội "${cleanTitle}".`);
        resetOppModal();
        return;
      }

      const oppRef = doc(collection(db, "opportunities"));
      const oppData = {
        title: cleanTitle,
        summary: cleanSummary,
        ...(cleanDetails ? { details: cleanDetails } : {}),
        ...(cleanMoreDetails ? { moreDetails: cleanMoreDetails } : {}),
        category: cleanCategory,
        ...(cleanReward ? { reward: cleanReward } : {}),
        ...(deadlineTimestamp ? { deadline: deadlineTimestamp } : {}),
        ...(validUrl ? { sourceUrl: validUrl } : {}),
        ...(safeImagePath ? { imagePath: safeImagePath } : {}),
        ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
        ...(fallbackInlineDataUrl ? { hasUploadedMedia: true } : {}),
        verified: true,
        status: "published" as const,
        createdAt: serverTimestamp(),
      };
      if (fallbackInlineDataUrl) {
        const batch = writeBatch(db);
        batch.set(oppRef, oppData);
        batch.set(doc(db, "opportunityMedia", oppRef.id), {
          imageDataUrl: fallbackInlineDataUrl,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        await setDoc(oppRef, oppData);
      }
      void syncSearchIndex(user, "opportunities", oppRef.id).catch(() =>
        setError(
          isEn
            ? "Opportunity created, but its search index has not updated yet."
            : "Cơ hội đã tạo nhưng chỉ mục tìm kiếm chưa cập nhật.",
        ),
      );
      setOpportunities((prev) => [
        {
          id: oppRef.id,
          title: cleanTitle,
          summary: cleanSummary,
          ...(cleanDetails ? { details: cleanDetails } : {}),
          ...(cleanMoreDetails ? { moreDetails: cleanMoreDetails } : {}),
          category: cleanCategory,
          ...(cleanReward ? { reward: cleanReward } : {}),
          ...(deadlineTimestamp ? { deadline: deadlineTimestamp } : {}),
          ...(validUrl ? { sourceUrl: validUrl } : {}),
          ...(safeImagePath ? { imagePath: safeImagePath } : {}),
          ...(fallbackInlineDataUrl ? { hasUploadedMedia: true } : {}),
          ...(displayImageUrl ? { imageUrl: displayImageUrl } : {}),
          verified: true,
          status: "published",
          createdAt: new Date(),
        },
        ...prev,
      ]);
      await logAdminAction("opportunity.create", "opportunity", oppRef.id, `Created opportunity: ${cleanTitle}`);
      setMessage(isEn ? `Published opportunity "${cleanTitle}".` : `Đã đăng cơ hội "${cleanTitle}" lên trang Kiếm tiền.`);
      resetOppModal();
    } catch (err) {
      if (uploadedPath && user) {
        try {
          const token = await user.getIdToken();
          await fetch("/api/media/upload", {
            method: "DELETE",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ path: uploadedPath }),
            cache: "no-store",
          });
        } catch { /* best-effort rollback */ }
      }
      setOppComposerError(
        err instanceof Error && err.message
          ? err.message
          : (isEn
              ? isEditing ? "Unable to update the opportunity." : "Unable to create the opportunity."
              : isEditing ? "Không thể cập nhật cơ hội." : "Không thể tạo cơ hội mới."),
      );
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, isEditing ? OperationType.UPDATE : OperationType.CREATE, editingOppId ? `opportunities/${editingOppId}` : "opportunities");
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
        purpose: cleanPurpose || undefined,
      });
      setDonateSummary(result.summary);
      setDonateLedger((prev) => [result.ledgerEntry, ...prev].slice(0, 100));
      setDonateLedgerPage(1);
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
      if (code === "DONATION_LIMIT_EXCEEDED") {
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
  const donateLedgerTotalPages = Math.max(1, Math.ceil(donateLedger.length / DONATE_LEDGER_PAGE_SIZE));
  const currentDonateLedgerPage = Math.min(donateLedgerPage, donateLedgerTotalPages);
  const pagedDonateLedger = useMemo(
    () =>
      donateLedger.slice(
        (currentDonateLedgerPage - 1) * DONATE_LEDGER_PAGE_SIZE,
        currentDonateLedgerPage * DONATE_LEDGER_PAGE_SIZE,
      ),
    [donateLedger, currentDonateLedgerPage],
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
          <ShieldAlert size={34} color="var(--red-ink)" />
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
            <Link className="btn btn-outline" href="/admin/monitoring">{isEn ? "Monitoring" : "Giám sát"}</Link>
            <Link className="btn btn-outline" href="/admin/deletion-requests">{isEn ? "Account deletion requests" : "Yêu cầu xóa tài khoản"}</Link>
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
                <>
                  <div className="grid">
                    {filteredMaterials.map((item) => {
                      const badge = materialStatusInfo(item.status, isEn);
                      const safeUrl = safeExternalUrl(item.sourceUrl);
                      const isBusy = busyId === item.id;
                      return (
                        <article className="card item-card" key={item.id} style={{ boxShadow: "none" }}>
                          <div className="item-meta">
                            <span className={badge.className}>{badge.label}</span>
                            <span className="badge badge-blue">{localizeMaterialLabel(item.category, isEn)}</span>
                            {item.format && <span className="badge">{localizeMaterialLabel(item.format, isEn)}</span>}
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
                  {hasMoreMaterials && (
                    <div className="admin-load-more-row">
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={loadingMoreTab === "materials"}
                        onClick={() => void loadMoreCollection("materials")}
                      >
                        {loadingMoreTab === "materials"
                          ? (isEn ? "Loading more..." : "Đang tải thêm...")
                          : (isEn ? "Load older materials" : "Tải thêm tài liệu")}
                      </button>
                    </div>
                  )}
                </>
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
                  <>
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
                                {item.status !== "published" && (
                                  <span className="badge">
                                    {item.status === "draft" ? (isEn ? "Draft" : "Bản nháp") : (isEn ? "Archived" : "Lưu trữ")}
                                  </span>
                                )}
                                {item.hasProtectedUrl && !safeUrl && (
                                  <span className="badge badge-blue">
                                    <Lock size={11} aria-hidden="true" />
                                    {isEn ? "Protected link" : "Liên kết được bảo vệ"}
                                  </span>
                                )}
                                {isPremiumToolPricing(item.pricing) && safeUrl && (
                                  <span className="badge badge-amber">
                                    <ShieldAlert size={11} aria-hidden="true" />
                                    {isEn ? "Public link — re-save to hide" : "Chưa ẩn link (lưu lại để khóa)"}
                                  </span>
                                )}
                                {safeUrl && (
                                  <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                                    {isEn ? "Open link" : "Mở liên kết"} <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
                                  </a>
                                )}
                                {item.status !== "archived" && (
                                  <button
                                    type="button"
                                    className="btn btn-outline"
                                    style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                                    disabled={busyId === item.id}
                                    onClick={() => openEditTool(item)}
                                  >
                                    <Pencil size={12} aria-hidden="true" />
                                    {isEn ? "Edit" : "Chỉnh sửa"}
                                  </button>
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
                    {hasMoreTools && (
                      <div className="admin-load-more-row">
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={loadingMoreTab === "tools"}
                          onClick={() => void loadMoreCollection("tools")}
                        >
                          {loadingMoreTab === "tools"
                            ? (isEn ? "Loading more..." : "Đang tải thêm...")
                            : (isEn ? "Load older tools" : "Tải thêm Tool")}
                        </button>
                      </div>
                    )}
                  </>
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
                    {isPremiumToolPricing(toolPricing) && (
                      <small>
                        {isEn
                          ? "Premium tool links are stored separately and protected by Firestore Rules for verified Premium members and Admins."
                          : "Liên kết Tool Premium được lưu tách riêng và chỉ tài khoản Premium hoặc Admin mới đọc được (xác thực trực tiếp bởi Firestore Rules)."}
                      </small>
                    )}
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

              {editingTool && (
                <div
                  className="forum-modal-backdrop"
                  role="presentation"
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget && !savingEditTool) {
                      editingToolIdRef.current = null;
                      setEditingTool(null);
                    }
                  }}
                >
                  <section
                    className="forum-composer-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="admin-tool-edit-title"
                  >
                    <div className="forum-composer-head">
                      <div>
                        <span className="eyebrow">STP TOOLS</span>
                        <h2 id="admin-tool-edit-title">{isEn ? "Edit tool" : "Chỉnh sửa Tool"}</h2>
                        <p>{editingTool.title}</p>
                      </div>
                      <button
                        type="button"
                        className="forum-modal-close"
                        disabled={savingEditTool}
                        onClick={() => { editingToolIdRef.current = null; setEditingTool(null); }}
                        aria-label={isEn ? "Close" : "Đóng"}
                      >
                        <X size={19} aria-hidden="true" />
                      </button>
                    </div>
                    <form className="forum-composer-form" onSubmit={(event) => void saveEditTool(event)}>
                      <div className="field">
                        <label htmlFor="edit-tool-title">{isEn ? "Tool name" : "Tên công cụ"}</label>
                        <input
                          id="edit-tool-title"
                          required
                          minLength={3}
                          maxLength={160}
                          value={editToolTitle}
                          onChange={(e) => setEditToolTitle(e.target.value)}
                        />
                      </div>
                      <div className="form-grid">
                        <div className="field">
                          <label htmlFor="edit-tool-category">{isEn ? "Category" : "Danh mục"}</label>
                          <select
                            id="edit-tool-category"
                            value={editToolCategory}
                            onChange={(e) => setEditToolCategory(e.target.value)}
                          >
                            {TOOL_CATEGORIES.map((c) => (
                              <option key={c} value={c}>{localizeToolCategory(c, isEn)}</option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="edit-tool-pricing">{isEn ? "Price / Plan" : "Chi phí / Gói"}</label>
                          <select
                            id="edit-tool-pricing"
                            value={editToolPricing}
                            onChange={(e) => setEditToolPricing(e.target.value)}
                          >
                            <option value="Miễn phí">{isEn ? "Free" : "Miễn phí"}</option>
                            <option value="Premium">Premium</option>
                          </select>
                        </div>
                      </div>
                      <div className="form-grid">
                        <div className="field">
                          <label htmlFor="edit-tool-status">{isEn ? "Status" : "Trạng thái"}</label>
                          <select
                            id="edit-tool-status"
                            value={editToolStatus}
                            onChange={(e) => setEditToolStatus(e.target.value as ToolRecord["status"])}
                          >
                            <option value="published">{isEn ? "Published" : "Đang hiển thị"}</option>
                            <option value="draft">{isEn ? "Draft" : "Bản nháp"}</option>
                            <option value="archived">{isEn ? "Archived" : "Lưu trữ"}</option>
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="edit-tool-url">{isEn ? "Official link" : "Liên kết chính thức"}</label>
                          <input
                            id="edit-tool-url"
                            type="url"
                            maxLength={2048}
                            value={editToolUrl}
                            onChange={(e) => {
                              setEditToolUrl(e.target.value);
                              setEditToolUrlTouched(true);
                              if (e.target.value.trim()) setClearEditToolProtectedUrl(false);
                            }}
                            placeholder={loadingEditToolUrl ? (isEn ? "Loading protected link..." : "Đang tải liên kết...") : "https://..."}
                            disabled={loadingEditToolUrl || clearEditToolProtectedUrl}
                          />
                          {isPremiumToolPricing(editToolPricing) && (
                            <small>
                              {isEn
                                ? "Leaving this field blank keeps the existing protected link. Enter a new URL to replace it."
                                : "Để trống ô này sẽ giữ nguyên liên kết bảo mật hiện tại. Nhập URL mới nếu muốn thay đổi."}
                            </small>
                          )}
                          {isPremiumToolPricing(editToolPricing) && editingTool?.hasProtectedUrl && (
                            <label className="inline-check" style={{ marginTop: "0.45rem", display: "flex", alignItems: "center", gap: "0.45rem" }}>
                              <input
                                type="checkbox"
                                checked={clearEditToolProtectedUrl}
                                onChange={(e) => {
                                  setClearEditToolProtectedUrl(e.target.checked);
                                  if (e.target.checked) setEditToolUrl("");
                                }}
                              />
                              <span>{isEn ? "Remove existing protected link" : "Xóa liên kết bảo mật hiện tại"}</span>
                            </label>
                          )}
                        </div>
                      </div>
                      <div className="field">
                        <label htmlFor="edit-tool-summary">{isEn ? "Tool description" : "Mô tả công cụ"}</label>
                        <textarea
                          id="edit-tool-summary"
                          rows={4}
                          required
                          minLength={10}
                          maxLength={2000}
                          value={editToolSummary}
                          onChange={(e) => setEditToolSummary(e.target.value)}
                        />
                      </div>
                      {editToolError && <div className="alert" role="status">{editToolError}</div>}
                      <div className="forum-composer-actions">
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={savingEditTool}
                          onClick={() => { editingToolIdRef.current = null; setEditingTool(null); }}
                        >
                          {isEn ? "Cancel" : "Hủy"}
                        </button>
                        <button type="submit" className="btn btn-primary" disabled={savingEditTool || loadingEditToolUrl}>
                          {savingEditTool ? (isEn ? "Saving..." : "Đang lưu...") : (isEn ? "Save changes" : "Lưu thay đổi")}
                        </button>
                      </div>
                    </form>
                  </section>
                </div>
              )}
            </div>
          )}

          {activeTab === "opportunities" && (
            <section className="card card-pad">
              <div className="panel-head">
                <div>
                  <h2 className="section-title">{isEn ? `Published opportunities (${opportunities.length})` : `Cơ hội đã đăng (${opportunities.length})`}</h2>
                  <p className="section-subtitle">{isEn ? "Displayed on the Opportunities page" : "Hiển thị tại trang Kiếm tiền & cơ hội"}</p>
                </div>
                <button
                  ref={oppOpenBtnRef}
                  type="button"
                  className="btn btn-primary"
                  onClick={openCreateOpportunity}
                >
                  <Plus size={15} aria-hidden="true" />
                  {isEn ? "Post opportunity" : "Đăng việc"}
                </button>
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
                  description={isEn ? "Click \"Post opportunity\" above to publish the first opportunity." : "Bấm nút \"Đăng việc\" ở trên để đăng cơ hội đầu tiên."}
                />
              ) : (
                <>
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
                              <span className="badge">{item.reward || (isEn ? "Negotiable / Details" : "Xem chi tiết")}</span>
                              {item.status !== "published" && (
                                <span className="badge">
                                  {item.status === "draft" ? (isEn ? "Draft" : "Bản nháp") : (isEn ? "Archived" : "Lưu trữ")}
                                </span>
                              )}
                              <span className="badge">
                                <CalendarClock size={11} aria-hidden="true" />
                                {formatOpportunityDeadlineLabel(item.deadline, formatDate, isEn)}
                              </span>
                              {(item.imagePath || item.imageUrl || item.hasUploadedMedia) && (
                                <span className="badge badge-green opp-admin-thumb-tag">
                                  <ImagePlus size={11} aria-hidden="true" />
                                  {isEn ? "Image" : "Có ảnh"}
                                </span>
                              )}
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                                onClick={() => {
                                  setPreviewOppImgFailed(false);
                                  setPreviewOpp(item);
                                  if (item.hasUploadedMedia && (!item.imageUrl || !item.imageUrl.startsWith("data:image/"))) {
                                    loadOpportunityMediaForAdmin(item.id, (dataUrl) => {
                                      setOpportunities((prev) => prev.map((row) => (row.id === item.id ? { ...row, imageUrl: dataUrl } : row)));
                                      setPreviewOpp((curr) => (curr?.id === item.id ? { ...curr, imageUrl: dataUrl } : curr));
                                    });
                                  }
                                }}
                              >
                                <Eye size={12} aria-hidden="true" />
                                {isEn ? "View post" : "Xem bài"}
                              </button>
                              {item.status !== "archived" && (
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                  style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                                  disabled={busyId === item.id}
                                  onClick={() => openEditOpportunity(item)}
                                >
                                  <Pencil size={12} aria-hidden="true" />
                                  {isEn ? "Edit" : "Chỉnh sửa"}
                                </button>
                              )}
                              {safeUrl && (
                                <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                                  {isEn ? "Official source" : "Nguồn chính thức"} <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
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
                  {hasMoreOpps && (
                    <div className="admin-load-more-row">
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={loadingMoreTab === "opportunities"}
                        onClick={() => void loadMoreCollection("opportunities")}
                      >
                        {loadingMoreTab === "opportunities"
                          ? (isEn ? "Loading more..." : "Đang tải thêm...")
                          : (isEn ? "Load older opportunities" : "Tải thêm cơ hội")}
                      </button>
                    </div>
                  )}
                </>
              )}

              {oppModalOpen && (
                <div
                  className="forum-modal-backdrop"
                  role="presentation"
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget && !creatingOpp) resetOppModal();
                  }}
                >
                  <section
                    className="forum-composer-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="admin-opp-modal-title"
                  >
                    <div className="forum-composer-head">
                      <div>
                        <span className="eyebrow">STP OPPORTUNITIES</span>
                        <h2 id="admin-opp-modal-title">
                          {editingOppId
                            ? (isEn ? "Edit opportunity" : "Chỉnh sửa cơ hội")
                            : (isEn ? "Post new opportunity" : "Đăng việc & cơ hội mới")}
                        </h2>
                        <p>
                          {editingOppId
                            ? (isEn ? "Update reward, deadline, detailed text or image." : "Cập nhật thông tin, hạn nộp, mô tả chi tiết hoặc ảnh.")
                            : (isEn ? "Publish immediately on the Opportunities page." : "Xuất bản ngay lên trang Kiếm tiền & cơ hội.")}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="forum-modal-close"
                        onClick={resetOppModal}
                        disabled={creatingOpp}
                        aria-label={isEn ? "Close" : "Đóng"}
                      >
                        <X size={19} aria-hidden="true" />
                      </button>
                    </div>

                    <form onSubmit={(event) => void saveOpportunity(event)} className="forum-composer-form">
                      <div className="field">
                        <label htmlFor="opp-title">{isEn ? "Opportunity title" : "Tiêu đề cơ hội"}</label>
                        <input
                          ref={oppTitleInputRef}
                          id="opp-title"
                          required
                          minLength={3}
                          maxLength={160}
                          value={oppTitle}
                          onChange={(e) => setOppTitle(e.target.value)}
                          placeholder={isEn ? "Example: Future Engineers Scholarship 2026" : "Ví dụ: Học bổng Kỹ sư tài năng 2026"}
                        />
                      </div>

                      <div className="form-grid">
                        <div className="field">
                          <label htmlFor="opp-category">{isEn ? "Category" : "Danh mục"}</label>
                          <select id="opp-category" value={oppCategory} onChange={(e) => setOppCategory(e.target.value)}>
                            {OPP_CATEGORIES.map((c) => (
                              <option key={c} value={c}>{localizeOpportunityCategory(c, isEn)}</option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="opp-income-amount">{isEn ? "Income" : "Tiền thu nhập"}</label>
                          <div className="opp-income-row">
                            <input
                              id="opp-income-amount"
                              type="text"
                              inputMode="decimal"
                              maxLength={16}
                              value={oppIncomeAmount}
                              onChange={(e) => {
                                const cleaned = e.target.value.replace(/[^0-9.,]/g, "");
                                setOppIncomeAmount(cleaned);
                                if (cleaned) setOppLegacyReward("");
                              }}
                              placeholder={oppIncomeUnit.startsWith("usd") ? "2" : "32"}
                              aria-label={isEn ? "Income amount" : "Số tiền thu nhập"}
                            />
                            <select
                              id="opp-income-unit"
                              value={oppIncomeUnit}
                              onChange={(e) => setOppIncomeUnit(e.target.value as OpportunityIncomeUnit)}
                              aria-label={isEn ? "Income unit" : "Đơn vị thu nhập"}
                            >
                              {OPPORTUNITY_INCOME_UNITS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {isEn ? opt.labelEn : opt.labelVi}
                                </option>
                              ))}
                            </select>
                          </div>
                          {(formatOpportunityIncome(oppIncomeAmount, oppIncomeUnit) || oppLegacyReward) && (
                            <small>
                              {isEn ? "Shown as:" : "Hiển thị:"}{" "}
                              <strong>{formatOpportunityIncome(oppIncomeAmount, oppIncomeUnit) || oppLegacyReward}</strong>
                            </small>
                          )}
                        </div>
                      </div>

                      <div className="form-grid">
                        <div className="field">
                          <label htmlFor="opp-deadline">{isEn ? "Deadline (optional)" : "Hạn nộp / Thời hạn (tùy chọn)"}</label>
                          <input
                            id="opp-deadline"
                            type="date"
                            value={oppDeadline}
                            onChange={(e) => setOppDeadline(e.target.value)}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="opp-url">{isEn ? "Official source (optional)" : "Nguồn chính thức (tùy chọn)"}</label>
                          <input
                            id="opp-url"
                            type="url"
                            maxLength={2048}
                            value={oppUrl}
                            onChange={(e) => setOppUrl(e.target.value)}
                            placeholder="https://..."
                          />
                        </div>
                      </div>

                      {editingOppId && (
                        <div className="field">
                          <label htmlFor="opp-status">{isEn ? "Status" : "Trạng thái hiển thị"}</label>
                          <select
                            id="opp-status"
                            value={oppStatus}
                            onChange={(e) => setOppStatus(e.target.value as OpportunityRecord["status"])}
                          >
                            <option value="published">{isEn ? "Published" : "Đang hiển thị"}</option>
                            <option value="draft">{isEn ? "Draft" : "Bản nháp"}</option>
                            <option value="archived">{isEn ? "Archived" : "Lưu trữ"}</option>
                          </select>
                        </div>
                      )}

                      <div className="field">
                        <label htmlFor="opp-summary">{isEn ? "Brief description (shown on outer card)" : "Mô tả sơ (hiển thị bên ngoài)"}</label>
                        <textarea
                          id="opp-summary"
                          rows={3}
                          style={{ minHeight: 84 }}
                          required
                          minLength={10}
                          maxLength={2000}
                          value={oppSummary}
                          onChange={(e) => setOppSummary(e.target.value)}
                          placeholder={isEn ? "Short overview shown directly on the opportunity card..." : "Tóm tắt ngắn gọn hiển thị ở thẻ bên ngoài..."}
                        />
                      </div>

                      <div className="field">
                        <div className="opp-format-toolbar">
                          <label htmlFor="opp-details">{isEn ? "Detailed description (shown when opened)" : "Mô tả chi tiết (hiển thị khi bấm mở bài)"}</label>
                          <div className="opp-format-buttons">
                            <button
                              type="button"
                              className="opp-format-btn"
                              onClick={() => applyOppFormat("details", "b")}
                              disabled={creatingOpp}
                              title={isEn ? "Bold (<b>text</b>)" : "In đậm (<b>chữ</b>)"}
                            >
                              <Bold size={12} aria-hidden="true" />
                              &lt;b&gt;
                            </button>
                            <button
                              type="button"
                              className="opp-format-btn"
                              onClick={() => applyOppFormat("details", "i")}
                              disabled={creatingOpp}
                              title={isEn ? "Italic (<i>text</i>)" : "In nghiêng (<i>chữ</i>)"}
                            >
                              <Italic size={12} aria-hidden="true" />
                              &lt;i&gt;
                            </button>
                          </div>
                        </div>
                        <textarea
                          ref={oppDetailsRef}
                          id="opp-details"
                          rows={5}
                          maxLength={8000}
                          value={oppDetails}
                          onChange={(e) => setOppDetails(e.target.value)}
                          placeholder={isEn ? "Full eligibility, benefits, instructions... You can use <b>bold</b> and <i>italic</i> tags." : "Nhập đầy đủ yêu cầu, quyền lợi, cách ứng tuyển... Có thể dùng <b>chữ đậm</b> và <i>chữ nghiêng</i>."}
                        />
                        <small>
                          {isEn
                            ? "Supports <b>bold</b> and <i>italic</i> formatting inside the detailed description."
                            : "Hỗ trợ thẻ <b>chữ đậm</b> và <i>chữ nghiêng</i> trong mô tả chi tiết."}
                        </small>
                      </div>

                      <div className="field">
                        <div className="opp-format-toolbar">
                          <label htmlFor="opp-more-details">
                            {isEn ? "Extended details (/opportunities/more page)" : "Chi tiết bổ sung (trang xem thêm)"}
                          </label>
                          <div className="opp-format-buttons">
                            <button
                              type="button"
                              className="opp-format-btn"
                              onClick={() => applyOppFormat("moreDetails", "b")}
                              disabled={creatingOpp}
                              title={isEn ? "Bold (<b>text</b>)" : "In đậm (<b>chữ</b>)"}
                            >
                              <Bold size={12} aria-hidden="true" />
                              &lt;b&gt;
                            </button>
                            <button
                              type="button"
                              className="opp-format-btn"
                              onClick={() => applyOppFormat("moreDetails", "i")}
                              disabled={creatingOpp}
                              title={isEn ? "Italic (<i>text</i>)" : "In nghiêng (<i>chữ</i>)"}
                            >
                              <Italic size={12} aria-hidden="true" />
                              &lt;i&gt;
                            </button>
                          </div>
                        </div>
                        <textarea
                          ref={oppMoreDetailsRef}
                          id="opp-more-details"
                          rows={5}
                          maxLength={12000}
                          value={oppMoreDetails}
                          onChange={(e) => setOppMoreDetails(e.target.value)}
                          placeholder={isEn ? "Shown on /opportunities/more?post=... Supports <b>bold</b> and <i>italic</i>." : "Nội dung chi tiết mở tại trang /opportunities/more?post=... Hỗ trợ <b>chữ đậm</b> và <i>chữ nghiêng</i>."}
                        />
                        <small>
                          {isEn
                            ? "Opened from the red \"click here\" link at the bottom of the job post."
                            : "Hiển thị khi người dùng bấm dòng chữ đỏ \"Nếu bạn muốn biết thêm chi tiết thì ấn vào đây\" ở cuối bài."}
                        </small>
                      </div>

                      <div className="forum-attachment-picker">
                        <label className="btn btn-outline forum-attach-btn">
                          <ImagePlus size={16} aria-hidden="true" />
                          {isEn ? "Upload image" : "Tải ảnh lên"}
                          <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={onChooseOppImage} />
                        </label>
                        <span>{isEn ? "JPG, PNG or WebP · up to 4 MB" : "JPG, PNG hoặc WebP · tối đa 4 MB"}</span>
                      </div>

                      {!oppImageFile && (
                        <div className="field">
                          <label htmlFor="opp-image-link">
                            {isEn ? "Or paste an HTTPS image link (optional)" : "Hoặc dán liên kết ảnh HTTPS (tùy chọn)"}
                          </label>
                          <input
                            id="opp-image-link"
                            type="url"
                            maxLength={2048}
                            value={oppImageLink}
                            onChange={(e) => {
                              setOppImageLink(e.target.value);
                            }}
                            placeholder="https://example.com/poster.jpg"
                          />
                        </div>
                      )}

                      {(() => {
                        const normalizedLinkPreview = parseHttpsImageLink(oppImageLink)
                          ? normalizeOpportunityImageUrl(parseHttpsImageLink(oppImageLink) || "")
                          : undefined;
                        const activeComposerPreview =
                          oppImagePreview
                          || normalizedLinkPreview
                          || (!oppRemovedExistingImage && !oppImageLink.trim() ? oppExistingImageUrl : undefined);
                        if (!activeComposerPreview) return null;
                        return (
                          <div className="forum-image-preview">
                            <Image
                              src={activeComposerPreview}
                              alt={isEn ? "Opportunity image preview" : "Xem trước ảnh cơ hội"}
                              width={600}
                              height={400}
                              sizes="(max-width: 760px) 100vw, 560px"
                              unoptimized
                            />
                          <button
                            type="button"
                            className="forum-preview-remove"
                            onClick={() => {
                              clearOppPreviewUrl();
                              setOppImageFile(null);
                              setOppImageLink("");
                              setOppRemovedExistingImage(true);
                            }}
                            aria-label={isEn ? "Remove image" : "Bỏ ảnh"}
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        </div>
                        );
                      })()}

                      {oppComposerError && <div className="alert" role="status">{oppComposerError}</div>}

                      <div className="forum-composer-actions">
                        <button type="button" className="btn btn-outline" onClick={resetOppModal} disabled={creatingOpp}>
                          {isEn ? "Cancel" : "Hủy"}
                        </button>
                        <button className="btn btn-primary" type="submit" disabled={creatingOpp || oppTitle.trim().length < 3 || oppSummary.trim().length < 10}>
                          {!editingOppId && <Plus size={15} aria-hidden="true" />}
                          {creatingOpp
                            ? (isEn ? "Saving..." : "Đang lưu...")
                            : editingOppId
                              ? (isEn ? "Save changes" : "Lưu thay đổi")
                              : (isEn ? "Post opportunity" : "Đăng việc")}
                        </button>
                      </div>
                    </form>
                  </section>
                </div>
              )}

              {previewOpp && (
                <div
                  className="forum-modal-backdrop"
                  role="presentation"
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget) setPreviewOpp(null);
                  }}
                >
                  <section
                    className="forum-composer-modal opp-detail-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="admin-opp-preview-title"
                  >
                    <div className="forum-composer-head">
                      <div>
                        <div className="opp-detail-meta" style={{ marginBottom: 6 }}>
                          <span className="badge badge-blue">{localizeOpportunityCategory(previewOpp.category, isEn)}</span>
                          {previewOpp.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}
                        </div>
                        <h2 id="admin-opp-preview-title">{previewOpp.title}</h2>
                      </div>
                      <button type="button" className="forum-modal-close" onClick={() => setPreviewOpp(null)} aria-label={isEn ? "Close" : "Đóng"}>
                        <X size={19} aria-hidden="true" />
                      </button>
                    </div>
                    <div className="opp-detail-body">
                      <div className="opp-detail-reward-box">
                        <div>
                          <span className="opp-detail-reward-label">{isEn ? "Income" : "Tiền thu nhập"}</span>
                          <span className="opp-detail-reward-value">{previewOpp.reward || (isEn ? "Open details" : "Thỏa thuận")}</span>
                        </div>
                        <span className="opp-detail-deadline">
                          <CalendarClock size={14} aria-hidden="true" />
                          {formatOpportunityDeadlineLabel(previewOpp.deadline, formatDate, isEn)}
                        </span>
                      </div>
                      {previewOpp.imageUrl && !previewOppImgFailed && (
                        <div className="opp-detail-image-wrap">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            key={previewOpp.imageUrl}
                            src={previewOpp.imageUrl}
                            alt={previewOpp.title}
                            className="opp-detail-image"
                            referrerPolicy="no-referrer"
                            onError={() => {
                              const currentUrl = previewOpp.imageUrl || "";
                              const canRefreshSigned = Boolean(previewOpp.imagePath || isSignedGcsUrl(currentUrl));
                              if (previewOpp.hasUploadedMedia && !currentUrl.startsWith("data:image/")) {
                                loadOpportunityMediaForAdmin(
                                  previewOpp.id,
                                  (dataUrl) => {
                                    setPreviewOpp((curr) => (curr?.id === previewOpp.id ? { ...curr, imageUrl: dataUrl } : curr));
                                    setOpportunities((prev) => prev.map((row) => (row.id === previewOpp.id ? { ...row, imageUrl: dataUrl } : row)));
                                    setPreviewOppImgFailed(false);
                                  },
                                  () => {
                                    if (!canRefreshSigned) setPreviewOppImgFailed(true);
                                  },
                                );
                              }
                              if (canRefreshSigned) {
                                void signOpportunityRows([{ ...previewOpp, imageUrl: undefined }]).then(([refreshed]) => {
                                  if (refreshed?.imageUrl && refreshed.imageUrl !== currentUrl) {
                                    setPreviewOpp(refreshed);
                                    setOpportunities((prev) => prev.map((row) => (row.id === refreshed.id ? refreshed : row)));
                                    return;
                                  }
                                  if (!previewOpp.hasUploadedMedia || currentUrl.startsWith("data:image/")) {
                                    setPreviewOppImgFailed(true);
                                  }
                                });
                                return;
                              }
                              if (!previewOpp.hasUploadedMedia || currentUrl.startsWith("data:image/")) {
                                setPreviewOppImgFailed(true);
                              }
                            }}
                          />
                        </div>
                      )}
                      {previewOppImgFailed && previewOpp.imageUrl && (
                        <div className="opp-detail-image-wrap">
                          <div className="opp-image-fallback">
                            <span>
                              {isEn
                                ? "Could not display the attached image directly."
                                : "Không thể hiển thị trực tiếp ảnh đính kèm."}
                            </span>
                            {safeExternalUrl(previewOpp.imageUrl) && (
                              <a
                                href={safeExternalUrl(previewOpp.imageUrl)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-outline"
                              >
                                {isEn ? "Open image" : "Mở ảnh gốc"}
                                <ArrowUpRight size={14} aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        </div>
                      )}
                      <SafeRichText
                        className="opp-detail-rich-text"
                        text={previewOpp.details?.trim() ? previewOpp.details : previewOpp.summary}
                      />
                      <Link
                        href={formatOpportunityMorePath(previewOpp.id)}
                        className="opp-more-link"
                      >
                        {isEn
                          ? "If you want to know more details, click here"
                          : "Nếu bạn muốn biết thêm chi tiết thì ấn vào đây"}
                      </Link>
                      <div className="opp-detail-actions">
                        <div className="opp-detail-actions-right">
                          {safeExternalUrl(previewOpp.sourceUrl) && (
                            <a
                              href={safeExternalUrl(previewOpp.sourceUrl) || undefined}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-outline"
                            >
                              {isEn ? "Official source" : "Nguồn chính thức"}
                              <ArrowUpRight size={14} aria-hidden="true" />
                            </a>
                          )}
                          <button type="button" className="btn btn-primary" onClick={() => setPreviewOpp(null)}>
                            {isEn ? "Close" : "Đóng"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>
                </div>
              )}
            </section>
          )}

          {activeTab === "donate" && (
            <div className="grid two-col">
              <section className="card card-pad">
                <div className="panel-head">
                  <div>
                    <h2 className="section-title">
                      {isEn ? "Manual Donate & Expense Controls (+)" : "Điều chỉnh Quỹ Donate (+)"}
                    </h2>
                    <p className="section-subtitle">
                      {isEn
                        ? "Record received donations and operational expenses. All changes update /about immediately and append to the public ledger."
                        : "Cộng thủ công tiền đóng góp nhận được và chi phí máy chủ đã dùng. Mọi thay đổi cập nhật ngay sang trang Giới thiệu và lưu vào sổ thu chi."}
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
                    <label>{isEn ? "Entry type (+)" : "Loại thao tác (+)"}</label>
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
                    <Plus size={15} aria-hidden="true" />
                    {savingDonate
                      ? isEn
                        ? "Updating fund..."
                        : "Đang cập nhật quỹ..."
                      : isEn
                        ? "Save entry & update ledger"
                        : "Xác nhận cộng & lưu sổ thu chi"}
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
                  <Server size={18} color="var(--blue-ink)" style={{ flex: "none", marginTop: 2 }} aria-hidden="true" />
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
                    <strong className="donate-metric-value" style={{ color: "var(--red-ink)" }}>
                      {formatVnd(donateSummary.totalUsedVnd)}
                    </strong>
                  </div>
                  <div className="donate-metric-card">
                    <span className="donate-metric-label">{isEn ? "Current balance" : "Số dư quỹ"}</span>
                    <strong
                      className="donate-metric-value"
                      style={{ color: donateSummary.balanceVnd < 0 ? "var(--red-ink)" : "var(--blue-ink)" }}
                    >
                      {formatVnd(donateSummary.balanceVnd)}
                    </strong>
                  </div>
                </div>

                <div ref={donateLedgerAnchorRef} className="pagination-anchor">
                  <div style={{ marginBottom: 8 }}>
                    <h3 style={{ fontSize: 15, margin: 0 }}>
                      {isEn ? `Recent adjustments (${donateLedger.length})` : `Nhật ký ghi nhận thu chi (${donateLedger.length})`}
                    </h3>
                    <p className="muted" style={{ fontSize: 12, margin: "3px 0 0" }}>
                      {isEn
                        ? `Showing ${DONATE_LEDGER_PAGE_SIZE} per page · Entries older than ${DONATION_LEDGER_RETENTION_DAYS} days are automatically deleted.`
                        : `Hiển thị ${DONATE_LEDGER_PAGE_SIZE} mục/trang · Tự động xóa bản ghi quá ${DONATION_LEDGER_RETENTION_DAYS} ngày.`}
                    </p>
                  </div>
                  {donateLedger.length === 0 ? (
                    <p className="muted" style={{ fontSize: 13 }}>
                      {isEn
                        ? "No entries recorded yet."
                        : "Chưa có giao dịch thu chi nào được ghi nhận."}
                    </p>
                  ) : (
                    <>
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
                            {pagedDonateLedger.map((entry) => {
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
                      <Pagination
                        currentPage={currentDonateLedgerPage}
                        totalPages={donateLedgerTotalPages}
                        totalItems={donateLedger.length}
                        pageSize={DONATE_LEDGER_PAGE_SIZE}
                        onPageChange={(nextPage) => {
                          setDonateLedgerPage(nextPage);
                          scrollToListAnchor(donateLedgerAnchorRef.current);
                        }}
                        isEn={isEn}
                        itemLabel={isEn ? "entries" : "giao dịch"}
                      />
                    </>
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
