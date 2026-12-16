import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  SEO_DESCRIPTION,
  SEO_KEYWORDS,
  SEO_TITLE,
  buildStructuredData,
  resolveSiteUrl,
} from "../../src/lib/seo-metadata.mjs";

test("Google Search Console verification file exists at public root with exact content", () => {
  const filePath = path.join(process.cwd(), "public", "google4fca74f3f0065159.html");
  assert.equal(fs.existsSync(filePath), true);
  const content = fs.readFileSync(filePath, "utf8").trim();
  assert.equal(content, "google-site-verification: google4fca74f3f0065159.html");
});

test("SEO keywords include at least 300 unique search terms and prefixes", () => {
  assert.ok(SEO_KEYWORDS.length >= 300, `Expected >= 300 SEO keywords, got ${SEO_KEYWORDS.length}`);
  assert.equal(new Set(SEO_KEYWORDS).size, SEO_KEYWORDS.length);
  assert.ok(SEO_TITLE.length >= 30 && SEO_TITLE.length <= 60);
  assert.ok(SEO_DESCRIPTION.length >= 120 && SEO_DESCRIPTION.length <= 160);
});

test("resolveSiteUrl resolves valid origins and falls back cleanly", () => {
  assert.equal(resolveSiteUrl({}), "https://tdtu-phi.vercel.app");
  assert.equal(resolveSiteUrl({ APP_URL: "https://example.com/path" }), "https://example.com");
  assert.equal(resolveSiteUrl({ VERCEL_URL: "my-preview.vercel.app" }), "https://my-preview.vercel.app");
  assert.equal(resolveSiteUrl({ APP_URL: "not a valid url" }), "https://tdtu-phi.vercel.app");
});

test("buildStructuredData returns WebSite, WebApplication, and Organization graph nodes", () => {
  const graph = buildStructuredData("https://tdtu-phi.vercel.app")["@graph"];
  assert.equal(Array.isArray(graph), true);
  assert.equal(graph.length, 3);
  const types = graph.map((node) => node["@type"]);
  assert.deepEqual(types, ["WebSite", "WebApplication", "Organization"]);
});
