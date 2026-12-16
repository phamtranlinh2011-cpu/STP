export declare const ACTIVE_DELETION_REQUEST_STATUSES: readonly string[];
export declare const RESUBMITTABLE_DELETION_REQUEST_STATUSES: readonly string[];

export type DeletionRequestCategory =
  | "none"
  | "active_review"
  | "active_processing"
  | "resubmittable"
  | "unknown";

export type DeletionRequestClassification = {
  exists: boolean;
  status: string | null;
  canSubmit: boolean;
  category: DeletionRequestCategory;
};

export declare function normalizeDeletionRequestStatus(rawStatus: unknown): string;

export declare function classifyDeletionRequestState(
  exists: boolean,
  rawStatus: unknown,
): DeletionRequestClassification;
