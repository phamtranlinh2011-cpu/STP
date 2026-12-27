"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Edit3,
  History,
  LockKeyhole,
  Plus,
  Save,
  Scale,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import {
  ClientClaimConflictError,
  MemberAccountGateError,
  ensureVerifiedMemberActor,
} from "@/lib/firebase/onboarding";
import { formatDate } from "@/lib/utils";

type DrlRecord = {
  id: string;
  uid: string;
  semester: string;
  score: number;
  studyScore?: number;
  disciplineScore?: number;
  activityScore?: number;
  citizenScore?: number;
  leadershipScore?: number;
  bonusScore?: number;
  note?: string;
  syncedAt?: unknown;
};

const CRITERIA = [
  {
    key: "studyScore" as const,
    labelVi: "1. Học tập / Học thuật",
    labelEn: "1. Study / Academics",
    shortVi: "1. Học tập / Học thuật (tối đa 20)",
    shortEn: "1. Study / Academics (max 20)",
    max: 20,
  },
  {
    key: "disciplineScore" as const,
    labelVi: "2. Chấp hành nội quy, quy chế, quy định của trường",
    labelEn: "2. Compliance with university rules & regulations",
    shortVi: "2. Chấp hành nội quy, quy chế (tối đa 20)",
    shortEn: "2. Rules & regulations compliance (max 20)",
    max: 20,
  },
  {
    key: "activityScore" as const,
    labelVi: "3. Chính trị – xã hội, văn hóa, văn nghệ, thể thao",
    labelEn: "3. Political, social, cultural & sports activities",
    shortVi: "3. Chính trị – xã hội, văn nghệ, thể thao (tối đa 20)",
    shortEn: "3. Political, cultural & sports (max 20)",
    max: 20,
  },
  {
    key: "citizenScore" as const,
    labelVi: "4. Hoạt động cộng đồng, công tác xã hội, tình nguyện",
    labelEn: "4. Community, social work & volunteering",
    shortVi: "4. Cộng đồng, công tác xã hội, tình nguyện (tối đa 20)",
    shortEn: "4. Community & volunteering (max 20)",
    max: 20,
  },
  {
    key: "leadershipScore" as const,
    labelVi: "5. Tinh thần tiên phong, gương mẫu",
    labelEn: "5. Pioneering & exemplary spirit",
    shortVi: "5. Tinh thần tiên phong, gương mẫu (tối đa 20)",
    shortEn: "5. Pioneering & exemplary spirit (max 20)",
    max: 20,
  },
  {
    key: "bonusScore" as const,
    labelVi: "6. Điểm thưởng",
    labelEn: "6. Bonus points",
    shortVi: "6. Điểm thưởng (tối đa 20)",
    shortEn: "6. Bonus points (max 20)",
    max: 20,
  },
];

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (ts instanceof Date) return ts.getTime();
  return 0;
}

function classifyScore(score: number, isEn = false): string {
  if (score >= 90) return isEn ? "Excellent" : "Xuất sắc";
  if (score >= 80) return isEn ? "Good" : "Tốt";
  if (score >= 65) return isEn ? "Fairly good" : "Khá";
  if (score >= 50) return isEn ? "Average" : "Trung bình";
  if (score >= 35) return isEn ? "Weak" : "Yếu";
  return isEn ? "Poor" : "Kém";
}

function clampNumber(raw: string, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(max, Math.round(num * 10) / 10);
}

export default function DrlPage() {
  const { user, accountReady, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [records, setRecords] = useState<DrlRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [openForm, setOpenForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [semester, setSemester] = useState("HK1 2026-2027");
  const [studyScore, setStudyScore] = useState("18");
  const [disciplineScore, setDisciplineScore] = useState("20");
  const [activityScore, setActivityScore] = useState("16");
  const [citizenScore, setCitizenScore] = useState("16");
  const [leadershipScore, setLeadershipScore] = useState("14");
  const [bonusScore, setBonusScore] = useState("4");
  const [note, setNote] = useState("");

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"error" | "success">("success");

  const loadRecords = useCallback(async () => {
    await Promise.resolve();
    if (!accountReady) return;
    if (!db || !user || !user.emailVerified) {
      setRecords([]);
      setLoadError("");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const snap = await getDocs(
        query(collection(db, "drlRecords"), where("uid", "==", user.uid), limit(20)),
      );
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as DrlRecord))
        .sort((a, b) => toMillis(b.syncedAt) - toMillis(a.syncedAt));
      setRecords(rows);
      setSelectedId((prev) => (prev && rows.some((r) => r.id === prev) ? prev : rows[0]?.id ?? null));
    } catch (err) {
      setLoadError(isEnRef.current ? "Could not load training-point records from Firestore." : "Không thể tải dữ liệu điểm rèn luyện từ Firestore.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.LIST, "drlRecords");
      }
    } finally {
      setLoading(false);
    }
  }, [user, accountReady]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadRecords();
    });
    return () => { active = false; };
  }, [loadRecords]);

  const activeRecord = useMemo(
    () => records.find((r) => r.id === selectedId) ?? records[0] ?? null,
    [records, selectedId],
  );

  const rawTotal = useMemo(() => {
    const sum =
      clampNumber(studyScore, 20) +
      clampNumber(disciplineScore, 20) +
      clampNumber(activityScore, 20) +
      clampNumber(citizenScore, 20) +
      clampNumber(leadershipScore, 20) +
      clampNumber(bonusScore, 20);
    return Math.round(sum * 10) / 10;
  }, [studyScore, disciplineScore, activityScore, citizenScore, leadershipScore, bonusScore]);

  const computedTotal = useMemo(() => Math.min(100, rawTotal), [rawTotal]);

  function startNew() {
    setEditingId(null);
    setSemester("HK1 2026-2027");
    setStudyScore("18");
    setDisciplineScore("20");
    setActivityScore("16");
    setCitizenScore("16");
    setLeadershipScore("14");
    setBonusScore("4");
    setNote("");
    setOpenForm(true);
    setMessage("");
  }

  function startEdit(rec: DrlRecord) {
    setEditingId(rec.id);
    setSemester(rec.semester);
    setStudyScore(String(Math.min(20, Math.max(0, Number(rec.studyScore ?? 0)))));
    setDisciplineScore(String(Math.min(20, Math.max(0, Number(rec.disciplineScore ?? 0)))));
    setActivityScore(String(Math.min(20, Math.max(0, Number(rec.activityScore ?? 0)))));
    setCitizenScore(String(Math.min(20, Math.max(0, Number(rec.citizenScore ?? 0)))));
    setLeadershipScore(String(Math.min(20, Math.max(0, Number(rec.leadershipScore ?? 0)))));
    setBonusScore(String(Math.min(20, Math.max(0, Number(rec.bonusScore ?? 0)))));
    setNote(rec.note ?? "");
    setOpenForm(true);
    setMessage("");
  }

  async function submitRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    if (!user || !db) {
      setMessage(isEn ? "Sign in to save your training points." : "Bạn cần đăng nhập để lưu điểm rèn luyện.");
      setMessageType("error");
      return;
    }
    if (!user.emailVerified) {
      setMessage(isEn ? "Verify your email before saving training points." : "Vui lòng xác minh email trước khi lưu điểm rèn luyện.");
      setMessageType("error");
      return;
    }

    const cleanSemester = semester.trim().slice(0, 32);
    const cleanNote = note.trim().slice(0, 500);
    if (cleanSemester.length < 2) {
      setMessage(isEn ? "The semester name must contain at least 2 characters (for example, Semester 1 2026-2027)." : "Tên học kỳ cần ít nhất 2 ký tự (ví dụ: HK1 2026-2027).");
      setMessageType("error");
      return;
    }

    const s1 = clampNumber(studyScore, 20);
    const s2 = clampNumber(disciplineScore, 20);
    const s3 = clampNumber(activityScore, 20);
    const s4 = clampNumber(citizenScore, 20);
    const s5 = clampNumber(leadershipScore, 20);
    const s6 = clampNumber(bonusScore, 20);
    const total = Math.min(100, Math.round((s1 + s2 + s3 + s4 + s5 + s6) * 10) / 10);

    const basePayload = {
      uid: user.uid,
      semester: cleanSemester,
      score: total,
      studyScore: s1,
      disciplineScore: s2,
      activityScore: s3,
      citizenScore: s4,
      leadershipScore: s5,
      bonusScore: s6,
      syncedAt: serverTimestamp(),
    };

    setSaving(true);
    try {
      await ensureVerifiedMemberActor(db, user, isEn, { requireMemberId: false });
      if (editingId) {
        await updateDoc(doc(db, "drlRecords", editingId), {
          ...basePayload,
          note: cleanNote ? cleanNote : deleteField(),
        });
        const updated: DrlRecord = {
          ...basePayload,
          ...(cleanNote ? { note: cleanNote } : {}),
          id: editingId,
          syncedAt: new Date(),
        };
        setRecords((prev) => [updated, ...prev.filter((r) => r.id !== editingId)]);
        setSelectedId(editingId);
        setMessage(isEn ? `Updated training points for ${cleanSemester}.` : `Đã cập nhật điểm DRL cho ${cleanSemester}.`);
      } else {
        const createPayload = {
          ...basePayload,
          ...(cleanNote ? { note: cleanNote } : {}),
        };
        const ref = await addDoc(collection(db, "drlRecords"), createPayload);
        const created: DrlRecord = {
          ...createPayload,
          id: ref.id,
          syncedAt: new Date(),
        };
        setRecords((prev) => [created, ...prev]);
        setSelectedId(ref.id);
        setMessage(isEn ? `Saved the training-point record for ${cleanSemester}.` : `Đã lưu bảng điểm DRL cho ${cleanSemester}.`);
      }
      setMessageType("success");
      setOpenForm(false);
      setEditingId(null);
    } catch (err) {
      setMessage(
        err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError
          ? err.message
          : (isEn ? "Could not save training points. Please try again." : "Không thể lưu điểm rèn luyện. Vui lòng thử lại."),
      );
      setMessageType("error");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, editingId ? OperationType.UPDATE : OperationType.CREATE, "drlRecords");
      }
    } finally {
      setSaving(false);
    }
  }

  async function removeRecord(rec: DrlRecord) {
    if (!db || !user) return;
    setDeletingId(rec.id);
    setMessage("");
    try {
      await ensureVerifiedMemberActor(db, user, isEn, { requireMemberId: false });
      await deleteDoc(doc(db, "drlRecords", rec.id));
      const remaining = records.filter((r) => r.id !== rec.id);
      setRecords(remaining);
      if (selectedId === rec.id) {
        setSelectedId(remaining[0]?.id ?? null);
      }
      setMessage(isEn ? `Deleted the record for ${rec.semester}.` : `Đã xóa bản ghi ${rec.semester}.`);
      setMessageType("success");
    } catch (err) {
      setMessage(
        err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError
          ? err.message
          : (isEn ? "Could not delete this record." : "Không thể xóa bản ghi này."),
      );
      setMessageType("error");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        logFirestoreError(err, OperationType.DELETE, `drlRecords/${rec.id}`);
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="STUDENT INTELLIGENCE"
        title={isEn ? "Training points" : "Điểm rèn luyện"}
        description={isEn ? "Track, calculate and store your TDTU training-point score by semester across 6 categories (max 20 each, total capped at 100)." : "Theo dõi, tự tính và lưu trữ bảng điểm rèn luyện TDTU theo học kỳ với 6 hạng mục (mỗi mục tối đa 20 điểm, tổng ghi nhận tối đa 100)."}
        action={
          <div className="toolbar" style={{ flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => (openForm ? setOpenForm(false) : startNew())}
            >
              <Plus size={15} />
              {openForm ? (isEn ? "Close form" : "Đóng biểu mẫu") : (isEn ? "Update training points" : "Cập nhật điểm DRL")}
            </button>
            <Link href="/tdtu/nghidinh" className="btn btn-outline">
              <Scale size={15} aria-hidden="true" />
              {isEn ? "TDTU Regulations" : "Luật TDTU"}
            </Link>
          </div>
        }
      />

      {message && <div className={`alert ${messageType === "success" ? "success" : ""}`}>{message}</div>}

      {openForm && (
        <section className="card card-pad" style={{ marginBottom: 18 }}>
          <div className="panel-head">
            <div>
              <h2 className="section-title">{editingId ? (isEn ? "Edit training points" : "Chỉnh sửa điểm DRL") : (isEn ? "Enter semester scores" : "Nhập điểm rèn luyện học kỳ")}</h2>
              <p className="section-subtitle">
                {isEn ? "Recorded total:" : "Tổng điểm ghi nhận:"} <strong>{computedTotal} / 100</strong> ({classifyScore(computedTotal, isEn)})
                {rawTotal > 100 && (
                  <span style={{ marginLeft: 8, color: "var(--blue-ink)" }}>
                    · {isEn ? `Raw sum ${rawTotal}/120, capped at 100` : `Tổng các mục ${rawTotal}/120, ghi nhận tối đa 100`}
                  </span>
                )}
              </p>
            </div>
            <span className="badge badge-blue">{isEn ? "Max 20/category · Cap 100" : "Tối đa 20/mục · Trần 100"}</span>
          </div>

          <form onSubmit={submitRecord}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="drl-semester">{isEn ? "Semester" : "Học kỳ"}</label>
                <input
                  id="drl-semester"
                  required
                  minLength={2}
                  maxLength={32}
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  placeholder={isEn ? "Example: Semester 1 2026-2027" : "Ví dụ: HK1 2026-2027"}
                />
              </div>
              <div className="field">
                <label htmlFor="drl-note">{isEn ? "Note (optional)" : "Ghi chú (tùy chọn)"}</label>
                <input
                  id="drl-note"
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={isEn ? "Example: Compared with the student portal" : "Ví dụ: Đã đối chiếu cổng sinh viên"}
                />
              </div>
            </div>

            <div className="grid three-col" style={{ marginBottom: 14 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="drl-c1">{isEn ? CRITERIA[0].shortEn : CRITERIA[0].shortVi}</label>
                <input id="drl-c1" type="number" min={0} max={20} step="0.5" value={studyScore} onChange={(e) => setStudyScore(e.target.value)} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="drl-c2">{isEn ? CRITERIA[1].shortEn : CRITERIA[1].shortVi}</label>
                <input id="drl-c2" type="number" min={0} max={20} step="0.5" value={disciplineScore} onChange={(e) => setDisciplineScore(e.target.value)} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="drl-c3">{isEn ? CRITERIA[2].shortEn : CRITERIA[2].shortVi}</label>
                <input id="drl-c3" type="number" min={0} max={20} step="0.5" value={activityScore} onChange={(e) => setActivityScore(e.target.value)} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="drl-c4">{isEn ? CRITERIA[3].shortEn : CRITERIA[3].shortVi}</label>
                <input id="drl-c4" type="number" min={0} max={20} step="0.5" value={citizenScore} onChange={(e) => setCitizenScore(e.target.value)} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="drl-c5">{isEn ? CRITERIA[4].shortEn : CRITERIA[4].shortVi}</label>
                <input id="drl-c5" type="number" min={0} max={20} step="0.5" value={leadershipScore} onChange={(e) => setLeadershipScore(e.target.value)} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="drl-c6">{isEn ? CRITERIA[5].shortEn : CRITERIA[5].shortVi}</label>
                <input id="drl-c6" type="number" min={0} max={20} step="0.5" value={bonusScore} onChange={(e) => setBonusScore(e.target.value)} />
              </div>
            </div>

            <div className="toolbar">
              <button className="btn btn-primary" type="submit" disabled={saving}>
                <Save size={14} />
                {saving ? (isEn ? "Saving..." : "Đang lưu...") : editingId ? (isEn ? "Save changes" : "Lưu thay đổi") : (isEn ? "Save scores" : "Lưu bảng điểm")}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setOpenForm(false);
                  setEditingId(null);
                }}
              >
                {isEn ? "Cancel" : "Hủy"}
              </button>
            </div>
          </form>
        </section>
      )}

      <div className="grid stats-grid">
        {[
          {
            label: isEn ? "Current score" : "Điểm DRL hiện tại",
            value: activeRecord ? `${activeRecord.score} / 100` : "—",
            icon: CheckCircle2,
            foot: activeRecord ? `${isEn ? "Grade:" : "Xếp loại:"} ${classifyScore(activeRecord.score, isEn)}` : (isEn ? "Select Update to add a record" : "Bấm Cập nhật điểm DRL để thêm"),
          },
          {
            label: isEn ? "Selected semester" : "Học kỳ đang xem",
            value: activeRecord ? activeRecord.semester : "—",
            icon: CalendarClock,
            foot: records.length > 0 ? (isEn ? `${records.length} saved semester(s)` : `${records.length} học kỳ đã lưu`) : (isEn ? "No semester yet" : "Chưa có học kỳ nào"),
          },
          {
            label: isEn ? "Last updated" : "Cập nhật gần nhất",
            value: activeRecord ? formatDate(activeRecord.syncedAt) : "—",
            icon: Clock3,
            foot: activeRecord ? (isEn ? "Saved to your STP account" : "Lưu trên tài khoản STP") : (isEn ? "Not yet updated" : "Chưa thực hiện"),
          },
          {
            label: isEn ? "Tracking mode" : "Chế độ theo dõi",
            value: activeRecord ? (isEn ? "Saved" : "Đã lưu") : (isEn ? "Manual" : "Thủ công"),
            icon: ShieldCheck,
            foot: isEn ? "Manual entry and safe review" : "Tự nhập & đối chiếu an toàn",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div className="card stat-card" key={item.label}>
              <div className="stat-top">
                <span>{item.label}</span>
                <span className="stat-icon">
                  <Icon size={17} />
                </span>
              </div>
              <div className="stat-value" style={{ fontSize: item.value.length > 10 ? 19 : 27 }}>
                {item.value}
              </div>
              <div className="stat-foot">{item.foot}</div>
            </div>
          );
        })}
      </div>

      <div className="grid two-col">
        <section className="card card-pad">
          <div className="panel-head">
            <div>
              <h2 className="section-title">{isEn ? "Score breakdown" : "Phân tích điểm theo tiêu chí"}</h2>
              <p className="section-subtitle">
                {activeRecord ? (isEn ? `Details for ${activeRecord.semester} · Max 20 per category, total capped at 100` : `Chi tiết ${activeRecord.semester} · Mỗi mục tối đa 20, tổng ghi nhận tối đa 100`) : (isEn ? "Update your scores to see the 6-category breakdown (max 20 each)" : "Cập nhật bảng điểm để xem phân bổ theo 6 hạng mục (tối đa 20 điểm/mục)")}
              </p>
            </div>
            <span className={`badge ${activeRecord ? "badge-green" : ""}`}>
              {activeRecord ? classifyScore(activeRecord.score, isEn) : (isEn ? "No data" : "Chưa có dữ liệu")}
            </span>
          </div>

          {loading ? (
            <LoadingSkeleton rows={4} label={isEn ? "Loading training points" : "Đang tải điểm rèn luyện"}/>
          ) : loadError && records.length === 0 ? (
            <ErrorState title={isEn ? "Training points could not be loaded" : "Không thể tải điểm rèn luyện"} description={loadError} retry={() => void loadRecords()} retryLabel={isEn ? "Try again" : "Thử lại"}/>
          ) : !activeRecord ? (
            <div className="empty-state">
              <div className="empty-icon" aria-hidden="true">
                <CalendarClock size={23} />
              </div>
              <strong>{isEn ? "No training-point data yet" : "Chưa có dữ liệu điểm rèn luyện"}</strong>
              <span>{isEn ? "Use Update training points above to save a semester record." : "Nhấn nút “Cập nhật điểm DRL” ở góc trên để lưu bảng điểm học kỳ của bạn."}</span>
            </div>
          ) : (
            <div className="grid" style={{ gap: 14 }}>
              {CRITERIA.map((c) => {
                const val = Number(activeRecord[c.key] ?? 0);
                const pct = Math.max(0, Math.min(100, (val / c.max) * 100));
                return (
                  <div key={c.key}>
                    <div className="toolbar" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{isEn ? c.labelEn : c.labelVi}</span>
                      <span className="badge badge-blue">{val} / {c.max}</span>
                    </div>
                    <div className="progress">
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
              {(() => {
                const sum = Math.round(CRITERIA.reduce((acc, item) => acc + Number(activeRecord[item.key] ?? 0), 0) * 10) / 10;
                if (sum <= 100) return null;
                return (
                  <p className="muted" style={{ margin: "2px 0 0", fontSize: 12 }}>
                    {isEn
                      ? `Raw sum across categories: ${sum} / 120 (recorded total capped at 100).`
                      : `Tổng điểm cộng các hạng mục: ${sum} / 120 (điểm ghi nhận tối đa 100).`}
                  </p>
                );
              })()}
              {activeRecord.note && (
                <p className="muted" style={{ margin: "4px 0 0", fontSize: 12 }}>
                  {isEn ? "Note:" : "Ghi chú:"} {activeRecord.note}
                </p>
              )}
            </div>
          )}
        </section>

        <section className="card card-pad">
          <div className="panel-head">
            <div>
              <h2 className="section-title">{isEn ? "Safety and privacy" : "Kết nối an toàn"}</h2>
              <p className="section-subtitle">{isEn ? "How STP protects your student account" : "Cách STP bảo vệ tài khoản sinh viên của bạn"}</p>
            </div>
            <ShieldCheck size={20} color="#159b62" />
          </div>
          <div className="list">
            <div className="list-row">
              <div className="list-icon">
                <LockKeyhole size={18} />
              </div>
              <div className="list-main">
                <strong>{isEn ? "No university portal password required" : "Không yêu cầu mật khẩu cổng trường" }</strong>
                <p>{isEn ? "STP does not request or store your TDTU student-portal password." : "STP không nhận hay lưu mật khẩu cổng sinh viên TDTU để đảm bảo an toàn tuyệt đối cho tài khoản học vụ." }</p>
              </div>
            </div>
            <div className="list-row">
              <div className="list-icon">
                <ShieldCheck size={18} />
              </div>
              <div className="list-main">
                <strong>{isEn ? "Official API/SSO only" : "Chỉ kết nối qua API/SSO chính thức" }</strong>
                <p>{isEn ? "Automatic synchronization with TDTU is enabled only when the university authorizes an official access method." : "Đồng bộ tự động với cổng TDTU chỉ được bật khi có phương thức truy xuất chính thức được nhà trường cho phép." }</p>
              </div>
            </div>
            <div className="list-row">
              <div className="list-icon">
                <CalendarClock size={18} />
              </div>
              <div className="list-main">
                <strong>{isEn ? "Private semester records" : "Lưu trữ riêng tư từng học kỳ" }</strong>
                <p>{isEn ? "Scores you enter are stored privately in your account for review across semesters." : "Dữ liệu bạn tự nhập được lưu bảo mật theo tài khoản riêng để tiện đối chiếu qua các kỳ học." }</p>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="card card-pad" style={{ marginTop: 18 }}>
        <div className="panel-head">
          <div>
            <h2 className="section-title">{isEn ? "Semester history" : "Lịch sử điểm rèn luyện theo học kỳ" }</h2>
            <p className="section-subtitle">{isEn ? "Select a semester to view or edit its details" : "Chọn một học kỳ để xem chi tiết hoặc chỉnh sửa" }</p>
          </div>
          <History size={18} color="var(--muted)" />
        </div>

        {loading ? (
          <LoadingSkeleton rows={3} label={isEn ? "Loading semester history" : "Đang tải lịch sử học kỳ"}/>
        ) : loadError && records.length === 0 ? (
          <ErrorState title={isEn ? "Semester history could not be loaded" : "Không thể tải lịch sử học kỳ"} description={loadError} retry={() => void loadRecords()} retryLabel={isEn ? "Try again" : "Thử lại"}/>
        ) : records.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              <AlertCircle size={22} />
            </div>
            <strong>{isEn ? "No semester records yet" : "Chưa có bản ghi học kỳ" }</strong>
            <span>{isEn ? "Your semester history will appear here after you save your first record." : "Khi bạn lưu bảng điểm đầu tiên, danh sách các học kỳ sẽ hiển thị tại đây."}</span>
          </div>
        ) : (
          <div className="list">
            {records.map((rec) => (
              <div className="list-row" key={rec.id}>
                <div className="list-icon">
                  <CheckCircle2 size={18} />
                </div>
                <div className="list-main">
                  <div className="toolbar" style={{ justifyContent: "space-between", gap: 8 }}>
                    <strong>{rec.semester}</strong>
                    <span className="badge badge-blue">
                      {rec.score} / 100 · {classifyScore(rec.score, isEn)}
                    </span>
                  </div>
                  <p>
                    {isEn ? "Updated" : "Cập nhật"} {formatDate(rec.syncedAt)}
                    {rec.note ? ` · ${rec.note}` : ""}
                  </p>
                  <div className="toolbar" style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className={`btn ${activeRecord?.id === rec.id ? "btn-primary" : "btn-outline"}`}
                      style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                      onClick={() => setSelectedId(rec.id)}
                    >
                      {activeRecord?.id === rec.id ? (isEn ? "Viewing" : "Đang xem") : (isEn ? "View details" : "Xem chi tiết")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                      onClick={() => startEdit(rec)}
                    >
                      <Edit3 size={12} />
                      {isEn ? "Edit" : "Sửa"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ minHeight: 28, padding: "0 10px", fontSize: 11 }}
                      disabled={deletingId === rec.id}
                      onClick={() => void removeRecord(rec)}
                    >
                      <Trash2 size={12} />
                      {deletingId === rec.id ? (isEn ? "Deleting..." : "Đang xóa...") : (isEn ? "Delete" : "Xóa")}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
