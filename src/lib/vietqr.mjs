export const STP_MOMO_VIETQR_CONFIG = Object.freeze({
  bin: "971025",
  accountNumber: "PSP2616316600000229",
  accountName: "LY HOANG GIA BAO",
  serviceCode: "QRIBFTTA",
  napasGuid: "A000000727",
  currencyCode: "704",
  countryCode: "VN",
  momoRef05: "MOMOW2W1110279",
  momoRef06: "yjQ5vT34HigwQz31yGXJkg",
});

function tlv(tag, value) {
  const str = String(value ?? "");
  const length = String(str.length).padStart(2, "0");
  return `${tag}${length}${str}`;
}

export function sanitizeVietQrNote(raw) {
  const normalized = String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9 #._-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized.slice(0, 50);
}

export function computeVietQrCrc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0
        ? ((crc << 1) ^ 0x1021) & 0xffff
        : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function parseVietQrTlv(payload) {
  const source = String(payload ?? "");
  const entries = [];
  let index = 0;
  while (index + 4 <= source.length) {
    const tag = source.slice(index, index + 2);
    const length = Number.parseInt(source.slice(index + 2, index + 4), 10);
    if (!Number.isFinite(length) || length < 0 || index + 4 + length > source.length) {
      break;
    }
    entries.push({
      tag,
      length,
      value: source.slice(index + 4, index + 4 + length),
    });
    index += 4 + length;
  }
  return entries;
}

export function buildDynamicVietQrPayload({
  amountVnd = 0,
  note = "",
  config = STP_MOMO_VIETQR_CONFIG,
} = {}) {
  const amountInt = Number.isFinite(Number(amountVnd))
    ? Math.max(0, Math.round(Number(amountVnd)))
    : 0;
  const cleanNote = sanitizeVietQrNote(note);
  const isDynamic = amountInt > 0 || cleanNote.length > 0;

  const merchantAccount = tlv("00", config.bin) + tlv("01", config.accountNumber);
  const merchantInfo = tlv("00", config.napasGuid)
    + tlv("01", merchantAccount)
    + tlv("02", config.serviceCode);

  const additionalFields = [
    config.momoRef05 ? tlv("05", config.momoRef05) : "",
    config.momoRef06 ? tlv("06", config.momoRef06) : "",
    cleanNote ? tlv("08", cleanNote) : "",
  ].join("");

  const body = [
    tlv("00", "01"),
    tlv("01", isDynamic ? "12" : "11"),
    tlv("38", merchantInfo),
    tlv("53", config.currencyCode),
    amountInt > 0 ? tlv("54", String(amountInt)) : "",
    tlv("58", config.countryCode),
    additionalFields ? tlv("62", additionalFields) : "",
    "6304",
  ].join("");

  return body + computeVietQrCrc16(body);
}
