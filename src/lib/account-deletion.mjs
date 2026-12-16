export const ACTIVE_DELETION_REQUEST_STATUSES = [
  "pending",
  "reviewing",
  "approved",
  "processing",
];

export const RESUBMITTABLE_DELETION_REQUEST_STATUSES = [
  "rejected",
  "failed",
];

export function normalizeDeletionRequestStatus(rawStatus) {
  return typeof rawStatus === "string" ? rawStatus.trim().toLowerCase() : "";
}

export function classifyDeletionRequestState(exists, rawStatus) {
  if (!exists) {
    return {
      exists: false,
      status: null,
      canSubmit: true,
      category: "none",
    };
  }

  const status = normalizeDeletionRequestStatus(rawStatus);
  if (status === "pending" || status === "reviewing") {
    return {
      exists: true,
      status,
      canSubmit: false,
      category: "active_review",
    };
  }

  if (status === "approved" || status === "processing") {
    return {
      exists: true,
      status,
      canSubmit: false,
      category: "active_processing",
    };
  }

  if (status === "rejected" || status === "failed") {
    return {
      exists: true,
      status,
      canSubmit: true,
      category: "resubmittable",
    };
  }

  return {
    exists: true,
    status: status || null,
    canSubmit: false,
    category: "unknown",
  };
}
