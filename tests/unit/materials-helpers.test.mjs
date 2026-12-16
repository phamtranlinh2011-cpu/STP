import test from "node:test";
import assert from "node:assert/strict";
import {
  MATERIAL_CATEGORIES,
  MATERIAL_FORMATS,
  localizeMaterialLabel,
} from "../../src/lib/materials-helpers.mjs";

test("material formats include Link, Tham khảo, and Ảnh / Video in place of Video / Tham khảo", () => {
  assert.deepEqual(MATERIAL_FORMATS, [
    "PDF / Drive",
    "Slide",
    "Ghi chú",
    "Source code",
    "Link",
    "Tham khảo",
    "Ảnh / Video",
  ]);
  assert.equal(MATERIAL_FORMATS.includes("Link"), true);
  assert.equal(MATERIAL_FORMATS.includes("Tham khảo"), true);
  assert.equal(MATERIAL_FORMATS.includes("Ảnh / Video"), true);
  assert.equal(MATERIAL_FORMATS.includes("Video / Tham khảo"), false);
});

test("localizeMaterialLabel translates active formats, categories, and legacy formats in English", () => {
  for (const cat of MATERIAL_CATEGORIES) {
    assert.ok(localizeMaterialLabel(cat, true).length > 0);
    assert.equal(localizeMaterialLabel(cat, false), cat);
  }
  assert.equal(localizeMaterialLabel("Link", true), "Link");
  assert.equal(localizeMaterialLabel("Tham khảo", true), "Reference");
  assert.equal(localizeMaterialLabel("Ảnh / Video", true), "Image / Video");
  assert.equal(localizeMaterialLabel("Slide", true), "Slides");
  assert.equal(localizeMaterialLabel("Ghi chú", true), "Notes");
  assert.equal(localizeMaterialLabel("Video / Tham khảo", true), "Video / References");
  assert.equal(localizeMaterialLabel("Tài liệu tham khảo", true), "Reference material");
});
