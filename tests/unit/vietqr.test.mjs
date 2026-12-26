import assert from "node:assert/strict";
import test from "node:test";
import {
  STP_MOMO_VIETQR_CONFIG,
  buildDynamicVietQrPayload,
  computeVietQrCrc16,
  parseVietQrTlv,
  sanitizeVietQrNote,
} from "../../src/lib/vietqr.mjs";

test("computeVietQrCrc16 matches the original MoMo VietQR checksum", () => {
  const originalStatic =
    "00020101021138630010A000000727013300069710250119PSP26163166000002290208QRIBFTTA53037045802VN62440514MOMOW2W11102790622yjQ5vT34HigwQz31yGXJkg6304D929";
  assert.equal(computeVietQrCrc16(originalStatic.slice(0, -4)), "D929");
  assert.equal(
    buildDynamicVietQrPayload({ amountVnd: 0, note: "" }),
    originalStatic,
  );
});

test("buildDynamicVietQrPayload embeds exact amount, sanitized note, preserved MoMo refs, and valid CRC-16", () => {
  const payload = buildDynamicVietQrPayload({
    amountVnd: 15000,
    note: "STP PREMIUM #000002 · nâng cấp",
  });

  const top = new Map(parseVietQrTlv(payload).map((item) => [item.tag, item.value]));
  assert.equal(top.get("00"), "01");
  assert.equal(top.get("01"), "12");
  assert.equal(top.get("53"), "704");
  assert.equal(top.get("54"), "15000");
  assert.equal(top.get("58"), "VN");
  assert.equal(top.get("63"), computeVietQrCrc16(payload.slice(0, -4)));

  const t38 = new Map(parseVietQrTlv(top.get("38")).map((item) => [item.tag, item.value]));
  assert.equal(t38.get("00"), "A000000727");
  assert.equal(t38.get("02"), "QRIBFTTA");
  const t38Sub = new Map(parseVietQrTlv(t38.get("01")).map((item) => [item.tag, item.value]));
  assert.equal(t38Sub.get("00"), STP_MOMO_VIETQR_CONFIG.bin);
  assert.equal(t38Sub.get("01"), STP_MOMO_VIETQR_CONFIG.accountNumber);

  const t62 = new Map(parseVietQrTlv(top.get("62")).map((item) => [item.tag, item.value]));
  assert.equal(t62.get("05"), STP_MOMO_VIETQR_CONFIG.momoRef05);
  assert.equal(t62.get("06"), STP_MOMO_VIETQR_CONFIG.momoRef06);
  assert.equal(t62.get("08"), "STP PREMIUM #000002 nang cap");
});

test("sanitizeVietQrNote strips diacritics, handles d-stroke, and truncates safely", () => {
  assert.equal(sanitizeVietQrNote("Đóng phí STP #000099!"), "Dong phi STP #000099");
  assert.equal(sanitizeVietQrNote("a".repeat(80)).length, 50);
});
