export type OpportunityIncomeUnit = "k_vnd_hour" | "k_vnd_month" | "usd_hour" | "usd_month";

export type OpportunityIncomeUnitOption = {
  value: OpportunityIncomeUnit;
  labelVi: string;
  labelEn: string;
  periodVi: string;
  periodEn: string;
  currency: "vnd" | "usd";
};

export declare const DEFAULT_OPPORTUNITY_INCOME_UNIT: OpportunityIncomeUnit;
export declare const OPPORTUNITY_INCOME_UNITS: OpportunityIncomeUnitOption[];
export declare function parsePositiveIncomeNumber(raw: string): number | null;
export declare function formatOpportunityIncome(rawAmount: string, unit?: OpportunityIncomeUnit): string;
export declare function parseOpportunityIncome(reward?: string | null): {
  amount: string;
  unit: OpportunityIncomeUnit;
} | null;
export declare function formatOpportunityDeadlineLabel(
  deadline: unknown,
  formatDateFn: (value: unknown) => string,
  isEn?: boolean,
): string;
export declare function normalizeOpportunityImageUrl(raw?: string | null): string | undefined;
export declare function formatOpportunityMorePath(postId: string): string;
