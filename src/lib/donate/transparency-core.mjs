export const DEFAULT_MONTHLY_TARGET_VND = 550000;
export const MAX_DONATE_AMOUNT_VND = 1000000000;
export const MAX_TOTAL_AMOUNT_VND = 10000000000;
export const DONATION_LEDGER_RETENTION_DAYS = 65;
export const AUDIT_LOG_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_DONATE_PURPOSE_VI =
  "Duy trì vận hành máy chủ, cơ sở dữ liệu và hạ tầng bảo mật giúp STP hoạt động miễn phí cho sinh viên TDTU.";
export const DEFAULT_DONATE_PURPOSE_EN =
  "Maintain servers, database infrastructure, and security operations so STP stays free for TDTU students.";

export const DONATION_OPERATIONS = new Set([
  "add_received",
  "add_spent",
  "subtract_received",
  "subtract_used",
]);

function clampNonNegInt(value, max = MAX_TOTAL_AMOUNT_VND) {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.floor(num));
}

export function toRetentionTimestampMs(value) {
  if (!value) return 0;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === "object") {
    if ("toMillis" in value && typeof value.toMillis === "function") {
      try {
        return value.toMillis();
      } catch {
        return 0;
      }
    }
    if ("toDate" in value && typeof value.toDate === "function") {
      try {
        return value.toDate().getTime();
      } catch {
        return 0;
      }
    }
    if ("seconds" in value && typeof value.seconds === "number") {
      const nanos = "nanoseconds" in value && typeof value.nanoseconds === "number" ? value.nanoseconds : 0;
      return value.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return 0;
}

export function isOlderThanRetentionDays(value, retentionDays, nowMs = Date.now()) {
  const ts = toRetentionTimestampMs(value);
  if (!ts || !Number.isFinite(retentionDays) || retentionDays <= 0) return false;
  return nowMs - ts > retentionDays * DAY_MS;
}

export function getVietnamMonthKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "2026";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

export function formatMonthLabel(monthKey, locale = "vi") {
  const match = typeof monthKey === "string" ? monthKey.match(/^(\d{4})-(\d{2})$/) : null;
  if (!match) return monthKey || "";
  const [, year, month] = match;
  return locale === "en" ? `${month}/${year}` : `Tháng ${Number(month)}/${year}`;
}

export function formatVnd(amount) {
  const numeric = typeof amount === "number" && Number.isFinite(amount) ? Math.trunc(amount) : 0;
  const formatted = new Intl.NumberFormat("vi-VN").format(Math.abs(numeric));
  return `${numeric < 0 ? "-" : ""}${formatted} đ`;
}

export function resolveEffectiveDonationSummary(raw, referenceDate = new Date()) {
  const currentMonthKey = getVietnamMonthKey(referenceDate);
  const record = raw && typeof raw === "object" ? raw : {};
  const storedMonthKey = typeof record.activeMonthKey === "string" ? record.activeMonthKey.trim() : "";
  const isCurrentMonth = storedMonthKey === currentMonthKey;

  const monthlyTargetVnd =
    typeof record.monthlyTargetVnd === "number" && Number.isFinite(record.monthlyTargetVnd) && record.monthlyTargetVnd >= 0
      ? Math.min(MAX_DONATE_AMOUNT_VND, Math.floor(record.monthlyTargetVnd))
      : DEFAULT_MONTHLY_TARGET_VND;

  const monthlyReceivedVnd = isCurrentMonth
    ? clampNonNegInt(record.monthlyReceivedVnd, MAX_DONATE_AMOUNT_VND)
    : 0;
  const totalReceivedVnd = clampNonNegInt(record.totalReceivedVnd, MAX_TOTAL_AMOUNT_VND);
  const totalUsedVnd = clampNonNegInt(record.totalUsedVnd, MAX_TOTAL_AMOUNT_VND);
  const balanceVnd = totalReceivedVnd - totalUsedVnd;
  const monthlyRemainingVnd = Math.max(0, monthlyTargetVnd - monthlyReceivedVnd);
  const monthlyProgressPct =
    monthlyTargetVnd > 0
      ? Math.min(100, Math.round((monthlyReceivedVnd / monthlyTargetVnd) * 100))
      : 0;
  const purpose =
    typeof record.purpose === "string" && record.purpose.trim().length >= 3
      ? record.purpose.trim().slice(0, 300)
      : DEFAULT_DONATE_PURPOSE_VI;

  return {
    purpose,
    monthlyTargetVnd,
    activeMonthKey: currentMonthKey,
    storedMonthKey: storedMonthKey || currentMonthKey,
    wasAutoResetForNewMonth: Boolean(storedMonthKey && storedMonthKey !== currentMonthKey),
    monthlyReceivedVnd,
    monthlyRemainingVnd,
    monthlyProgressPct,
    totalReceivedVnd,
    totalUsedVnd,
    balanceVnd,
    updatedAt: record.updatedAt ?? null,
  };
}

export function applyDonationAdjustment(currentRaw, params, referenceDate = new Date()) {
  const operation = typeof params?.operation === "string" ? params.operation : "";
  if (!DONATION_OPERATIONS.has(operation)) {
    throw new Error("INVALID_DONATION_OPERATION");
  }

  const rawAmount = typeof params?.amountVnd === "number" ? params.amountVnd : Number(params?.amountVnd);
  if (!Number.isInteger(rawAmount) || rawAmount < 1 || rawAmount > MAX_DONATE_AMOUNT_VND) {
    throw new Error("INVALID_DONATION_AMOUNT");
  }
  const amountVnd = rawAmount;

  const currentMonthKey = getVietnamMonthKey(referenceDate);
  const existing = currentRaw && typeof currentRaw === "object" ? currentRaw : {};
  const isSameMonth = existing.activeMonthKey === currentMonthKey;
  const baseMonthlyReceived = isSameMonth
    ? clampNonNegInt(existing.monthlyReceivedVnd, MAX_DONATE_AMOUNT_VND)
    : 0;
  const baseTotalReceived = clampNonNegInt(existing.totalReceivedVnd, MAX_TOTAL_AMOUNT_VND);
  const baseTotalUsed = clampNonNegInt(existing.totalUsedVnd, MAX_TOTAL_AMOUNT_VND);

  const monthlyTargetVnd =
    typeof params?.monthlyTargetVnd === "number" && Number.isInteger(params.monthlyTargetVnd) && params.monthlyTargetVnd >= 0
      ? Math.min(MAX_DONATE_AMOUNT_VND, params.monthlyTargetVnd)
      : typeof existing.monthlyTargetVnd === "number" && Number.isFinite(existing.monthlyTargetVnd) && existing.monthlyTargetVnd >= 0
        ? Math.min(MAX_DONATE_AMOUNT_VND, Math.floor(existing.monthlyTargetVnd))
        : DEFAULT_MONTHLY_TARGET_VND;

  const customPurpose = typeof params?.purpose === "string" ? params.purpose.trim().slice(0, 300) : "";
  const purpose =
    customPurpose.length >= 3
      ? customPurpose
      : typeof existing.purpose === "string" && existing.purpose.trim().length >= 3
        ? existing.purpose.trim().slice(0, 300)
        : DEFAULT_DONATE_PURPOSE_VI;

  let nextMonthlyReceived = baseMonthlyReceived;
  let nextTotalReceived = baseTotalReceived;
  let nextTotalUsed = baseTotalUsed;

  if (operation === "add_received") {
    nextTotalReceived = baseTotalReceived + amountVnd;
    nextMonthlyReceived = baseMonthlyReceived + amountVnd;
  } else if (operation === "add_spent") {
    nextTotalUsed = baseTotalUsed + amountVnd;
  } else if (operation === "subtract_received") {
    if (amountVnd > baseTotalReceived) {
      throw new Error("AMOUNT_EXCEEDS_TOTAL_RECEIVED");
    }
    nextTotalReceived = baseTotalReceived - amountVnd;
    const applyToMonth = params?.applyToMonth !== false;
    nextMonthlyReceived = applyToMonth ? Math.max(0, baseMonthlyReceived - amountVnd) : baseMonthlyReceived;
  } else if (operation === "subtract_used") {
    if (amountVnd > baseTotalUsed) {
      throw new Error("AMOUNT_EXCEEDS_TOTAL_USED");
    }
    nextTotalUsed = baseTotalUsed - amountVnd;
  }

  if (
    nextMonthlyReceived > MAX_DONATE_AMOUNT_VND ||
    nextTotalReceived > MAX_TOTAL_AMOUNT_VND ||
    nextTotalUsed > MAX_TOTAL_AMOUNT_VND
  ) {
    throw new Error("DONATION_LIMIT_EXCEEDED");
  }

  return {
    status: "published",
    purpose,
    monthlyTargetVnd,
    activeMonthKey: currentMonthKey,
    monthlyReceivedVnd: nextMonthlyReceived,
    totalReceivedVnd: nextTotalReceived,
    totalUsedVnd: nextTotalUsed,
  };
}
