export declare const DEFAULT_MONTHLY_TARGET_VND: number;
export declare const MAX_DONATE_AMOUNT_VND: number;
export declare const MAX_TOTAL_AMOUNT_VND: number;
export declare const DONATION_LEDGER_RETENTION_DAYS: number;
export declare const AUDIT_LOG_RETENTION_DAYS: number;
export declare const DEFAULT_DONATE_PURPOSE_VI: string;
export declare const DEFAULT_DONATE_PURPOSE_EN: string;

export type DonationOperation =
  | "add_received"
  | "add_spent"
  | "subtract_received"
  | "subtract_used";

export declare const DONATION_OPERATIONS: ReadonlySet<DonationOperation>;

export interface DonationSummaryRecord {
  status?: string;
  purpose?: string;
  monthlyTargetVnd?: number;
  activeMonthKey?: string;
  monthlyReceivedVnd?: number;
  totalReceivedVnd?: number;
  totalUsedVnd?: number;
  updatedAt?: unknown;
}

export interface EffectiveDonationSummary {
  purpose: string;
  monthlyTargetVnd: number;
  activeMonthKey: string;
  storedMonthKey: string;
  wasAutoResetForNewMonth: boolean;
  monthlyReceivedVnd: number;
  monthlyRemainingVnd: number;
  monthlyProgressPct: number;
  totalReceivedVnd: number;
  totalUsedVnd: number;
  balanceVnd: number;
  updatedAt: unknown;
}

export declare function toRetentionTimestampMs(value: unknown): number;
export declare function isOlderThanRetentionDays(
  value: unknown,
  retentionDays: number,
  nowMs?: number,
): boolean;
export declare function getVietnamMonthKey(date?: Date): string;
export declare function formatMonthLabel(monthKey: string, locale?: string): string;
export declare function formatVnd(amount: number): string;
export declare function resolveEffectiveDonationSummary(
  raw: DonationSummaryRecord | null | undefined,
  referenceDate?: Date,
): EffectiveDonationSummary;

export declare function applyDonationAdjustment(
  currentRaw: DonationSummaryRecord | null | undefined,
  params: {
    operation: DonationOperation;
    amountVnd: number;
    applyToMonth?: boolean;
    monthlyTargetVnd?: number;
    purpose?: string;
  },
  referenceDate?: Date,
): {
  status: "published";
  purpose: string;
  monthlyTargetVnd: number;
  activeMonthKey: string;
  monthlyReceivedVnd: number;
  totalReceivedVnd: number;
  totalUsedVnd: number;
};
