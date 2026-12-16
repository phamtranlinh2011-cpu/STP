import assert from "node:assert/strict";
import test from "node:test";
import { parseInlineRichText, stripInlineFormatTags } from "../../src/lib/rich-text.mjs";

test("parseInlineRichText parses bold, italic, and nested tags cleanly", () => {
  assert.deepEqual(parseInlineRichText("Xin chào <b>STP</b> và <i>sinh viên</i>!"), [
    { type: "text", text: "Xin chào " },
    { type: "bold", children: [{ type: "text", text: "STP" }] },
    { type: "text", text: " và " },
    { type: "italic", children: [{ type: "text", text: "sinh viên" }] },
    { type: "text", text: "!" },
  ]);

  assert.deepEqual(parseInlineRichText("<B><I>Quan trọng</I></B>"), [
    {
      type: "bold",
      children: [{ type: "italic", children: [{ type: "text", text: "Quan trọng" }] }],
    },
  ]);
});

test("parseInlineRichText preserves unmatched tags and neutralizes arbitrary HTML/XSS strings as literal text", () => {
  assert.deepEqual(parseInlineRichText("<b>chưa đóng và <i>nghiêng</i>"), [
    { type: "text", text: "<b>chưa đóng và " },
    { type: "italic", children: [{ type: "text", text: "nghiêng" }] },
  ]);

  assert.deepEqual(parseInlineRichText("mở</b> bình thường"), [
    { type: "text", text: "mở</b> bình thường" },
  ]);

  const xssPayload = '<script>alert(1)</script><img src=x onerror=alert(1)><b onclick="evil()">hi</b>';
  assert.deepEqual(parseInlineRichText(xssPayload), [
    { type: "text", text: xssPayload },
  ]);
});

test("stripInlineFormatTags removes <b> and <i> markers cleanly for search indexing", () => {
  assert.equal(
    stripInlineFormatTags("Hỗ trợ <b>5.000.000đ</b> và <i>mentoring</i>").replace(/\s+/g, " ").trim(),
    "Hỗ trợ 5.000.000đ và mentoring",
  );
});
