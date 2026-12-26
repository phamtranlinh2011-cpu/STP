export const DEFAULT_OPPORTUNITY_INCOME_UNIT = "k_vnd_hour";

export const OPPORTUNITY_INCOME_UNITS = [
  {
    value: "k_vnd_hour",
    labelVi: "nghìn đồng / giờ",
    labelEn: "thousand VND / hour",
    periodVi: "giờ",
    periodEn: "hour",
    currency: "vnd",
  },
  {
    value: "k_vnd_month",
    labelVi: "nghìn đồng / tháng",
    labelEn: "thousand VND / month",
    periodVi: "tháng",
    periodEn: "month",
    currency: "vnd",
  },
  {
    value: "usd_hour",
    labelVi: "dollar / giờ",
    labelEn: "dollar / hour",
    periodVi: "giờ",
    periodEn: "hour",
    currency: "usd",
  },
  {
    value: "usd_month",
    labelVi: "dollar / tháng",
    labelEn: "dollar / month",
    periodVi: "tháng",
    periodEn: "month",
    currency: "usd",
  },
];

const UNIT_MAP = new Map(OPPORTUNITY_INCOME_UNITS.map((item) => [item.value, item]));

export function parsePositiveIncomeNumber(raw) {
  const cleaned = String(raw ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  if (!cleaned) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 1_000_000_000) return null;
  return num;
}

export function formatOpportunityIncome(rawAmount, unit = DEFAULT_OPPORTUNITY_INCOME_UNIT) {
  const num = parsePositiveIncomeNumber(rawAmount);
  if (num === null) return "";
  const spec = UNIT_MAP.get(unit) || UNIT_MAP.get(DEFAULT_OPPORTUNITY_INCOME_UNIT);
  if (spec.currency === "vnd") {
    const fullVnd = Math.round(num * 1000);
    const formatted = fullVnd.toLocaleString("vi-VN");
    return `Khoảng ${formatted}đ / ${spec.periodVi}`;
  }
  const formattedUsd = Number.isInteger(num)
    ? num.toLocaleString("vi-VN")
    : num.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  return `Khoảng ${formattedUsd} dollar / ${spec.periodVi}`;
}

export function parseOpportunityIncome(reward) {
  const text = String(reward ?? "").trim();
  if (!text) return null;

  const vndMatch = text.match(/^(?:Khoảng\s+)?([\d.,]+)\s*(?:đ|vnđ|vnd)\s*\/\s*(giờ|tháng)$/i);
  if (vndMatch) {
    const digitsOnly = vndMatch[1].replace(/\./g, "").replace(",", ".");
    const fullAmount = Number(digitsOnly);
    if (!Number.isFinite(fullAmount) || fullAmount <= 0) return null;
    const thousands = Math.round((fullAmount / 1000) * 100) / 100;
    const unit = vndMatch[2].toLowerCase() === "tháng" ? "k_vnd_month" : "k_vnd_hour";
    return { amount: String(thousands), unit };
  }

  const usdMatch = text.match(/^(?:Khoảng\s+)?([\d.,]+)\s*(?:dollar|usd|\$)\s*\/\s*(giờ|tháng)$/i);
  if (usdMatch) {
    const digitsOnly = usdMatch[1].replace(/\./g, "").replace(",", ".");
    const amountNum = Number(digitsOnly);
    if (!Number.isFinite(amountNum) || amountNum <= 0) return null;
    const unit = usdMatch[2].toLowerCase() === "tháng" ? "usd_month" : "usd_hour";
    return { amount: String(amountNum), unit };
  }

  return null;
}

export function formatOpportunityDeadlineLabel(deadline, formatDateFn, isEn = false) {
  const prefix = isEn ? "Deadline:" : "Hạn:";
  if (!deadline) return `${prefix} ${isEn ? "none" : "không có"}`;
  const formatted = formatDateFn(deadline);
  if (!formatted || formatted === "—" || formatted === "-" || /chưa cập nhật/i.test(formatted)) {
    return `${prefix} ${isEn ? "none" : "không có"}`;
  }
  return `${prefix} ${formatted}`;
}

export function normalizeOpportunityImageUrl(raw) {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("https://")) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname === "drive.google.com") {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/);
      if (fileMatch) {
        return `https://drive.google.com/uc?export=view&id=${fileMatch[1]}`;
      }
      const idParam = parsed.searchParams.get("id");
      if (idParam && /^[A-Za-z0-9_-]{10,}$/.test(idParam)) {
        return `https://drive.google.com/uc?export=view&id=${idParam}`;
      }
    }
    return trimmed;
  } catch {
    return undefined;
  }
}

export function formatOpportunityMorePath(postId) {
  return `/opportunities/more?post=${encodeURIComponent(String(postId || "").trim())}`;
}
