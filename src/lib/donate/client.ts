import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import {
  applyDonationAdjustment,
  resolveEffectiveDonationSummary,
  type DonationOperation,
  type DonationSummaryRecord,
  type EffectiveDonationSummary,
} from "./transparency-core.mjs";

export interface DonationLedgerItem {
  id: string;
  operation: DonationOperation;
  amountVnd: number;
  monthKey: string;
  note: string;
  applyToMonth?: boolean;
  createdAt?: unknown;
}

function toMillis(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  if ("toMillis" in value && typeof (value as { toMillis?: unknown }).toMillis === "function") {
    try {
      return (value as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  if (value instanceof Date) return value.getTime();
  return 0;
}

export async function fetchDonationTransparency(): Promise<{
  summary: EffectiveDonationSummary;
  ledger: DonationLedgerItem[];
}> {
  if (!db) {
    return {
      summary: resolveEffectiveDonationSummary(null),
      ledger: [],
    };
  }

  let rawSummary: DonationSummaryRecord | null = null;
  try {
    const snap = await getDoc(doc(db, "donationTransparency", "summary"));
    if (snap.exists()) {
      rawSummary = snap.data() as DonationSummaryRecord;
    }
  } catch (error) {
    logFirestoreError(error, OperationType.GET, "donationTransparency/summary");
    throw error;
  }

  let ledger: DonationLedgerItem[] = [];
  try {
    const orderedQuery = query(
      collection(db, "donationLedger"),
      where("status", "==", "published"),
      orderBy("createdAt", "desc"),
      limit(30),
    );
    const snap = await getDocs(orderedQuery);
    ledger = snap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<DonationLedgerItem, "id">),
    }));
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";
    if (code === "failed-precondition" || (error instanceof Error && /index/i.test(error.message))) {
      try {
        const fallbackSnap = await getDocs(
          query(collection(db, "donationLedger"), where("status", "==", "published"), limit(60)),
        );
        ledger = fallbackSnap.docs
          .map((item) => ({
            id: item.id,
            ...(item.data() as Omit<DonationLedgerItem, "id">),
          }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
          .slice(0, 30);
      } catch (fallbackError) {
        logFirestoreError(fallbackError, OperationType.LIST, "donationLedger");
        throw fallbackError;
      }
    } else {
      logFirestoreError(error, OperationType.LIST, "donationLedger");
      throw error;
    }
  }

  return {
    summary: resolveEffectiveDonationSummary(rawSummary),
    ledger,
  };
}

export async function recordAdminDonationAdjustment(input: {
  operation: DonationOperation;
  amountVnd: number;
  note: string;
  applyToMonth?: boolean;
  purpose?: string;
}): Promise<{
  summary: EffectiveDonationSummary;
  ledgerEntry: DonationLedgerItem;
}> {
  if (!db) {
    throw new Error("FIRESTORE_UNAVAILABLE");
  }

  const database = db;
  const cleanNote = input.note.trim().replace(/\s+/g, " ").slice(0, 200);
  const summaryRef = doc(database, "donationTransparency", "summary");
  const ledgerRef = doc(collection(database, "donationLedger"));

  try {
    const result = await runTransaction(database, async (transaction) => {
      const snap = await transaction.get(summaryRef);
      const currentRaw = snap.exists() ? (snap.data() as DonationSummaryRecord) : null;
      const nextSummary = applyDonationAdjustment(currentRaw, {
        operation: input.operation,
        amountVnd: input.amountVnd,
        applyToMonth: input.applyToMonth,
        purpose: input.purpose,
      });

      transaction.set(summaryRef, {
        ...nextSummary,
        updatedAt: serverTimestamp(),
      });

      const ledgerPayload: Record<string, unknown> = {
        status: "published",
        operation: input.operation,
        amountVnd: Math.trunc(input.amountVnd),
        monthKey: nextSummary.activeMonthKey,
        note: cleanNote,
        createdAt: serverTimestamp(),
      };
      if (input.operation === "subtract_received") {
        ledgerPayload.applyToMonth = input.applyToMonth !== false;
      }
      transaction.set(ledgerRef, ledgerPayload);

      return {
        summary: resolveEffectiveDonationSummary({
          ...nextSummary,
          updatedAt: new Date(),
        }),
        ledgerEntry: {
          id: ledgerRef.id,
          operation: input.operation,
          amountVnd: Math.trunc(input.amountVnd),
          monthKey: nextSummary.activeMonthKey,
          note: cleanNote,
          ...(input.operation === "subtract_received"
            ? { applyToMonth: input.applyToMonth !== false }
            : {}),
          createdAt: new Date(),
        },
      };
    });

    return result;
  } catch (error) {
    if (error instanceof Error && /permission|insufficient/i.test(error.message)) {
      logFirestoreError(error, OperationType.WRITE, "donationTransparency/summary");
    }
    throw error;
  }
}
