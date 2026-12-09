export function initials(name?: string | null) {
  if (!name) return "ST";
  return name.trim().split(/\s+/).slice(-2).map(part => part[0]?.toLocaleUpperCase("vi-VN") ?? "").join("");
}

export function formatDate(value: unknown, locale = "vi-VN") {
  if (!value) return "—";
  const date = value instanceof Date ? value : typeof value === "object" && value && "toDate" in value && typeof (value as {toDate?: unknown}).toDate === "function" ? (value as {toDate: () => Date}).toDate() : new Date(String(value));
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

export function cleanText(value: string, max: number) { return value.trim().replace(/\s+/g, " ").slice(0, max); }

export function safeExternalUrl(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

