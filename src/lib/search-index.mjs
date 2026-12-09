export function normalizeSearchText(value) {
  return String(value ?? "")
    .toLocaleLowerCase("vi-VN")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildSearchTokens(...values) {
  const normalized = normalizeSearchText(values.filter(value => typeof value === "string").join(" "));
  const words = new Set(normalized.split(" ").filter(word => word.length >= 2));
  const tokens = new Set();
  for (const word of words) {
    const max = Math.min(word.length, 18);
    for (let length = 2; length <= max; length += 1) tokens.add(word.slice(0, length));
  }
  return [...tokens].slice(0, 1200);
}

export function querySearchTerms(value) {
  return [...new Set(normalizeSearchText(value).split(" ").filter(word => word.length >= 2).map(word => word.slice(0, 18)))].slice(0, 10);
}
