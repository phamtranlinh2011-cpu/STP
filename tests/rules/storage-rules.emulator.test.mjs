import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const requireTools = createRequire(path.join(process.env.STP_RULES_TEST_TOOLS_DIR || process.cwd(), "package.json"));
const { initializeTestEnvironment, assertFails } = requireTools("@firebase/rules-unit-testing");
const { ref, uploadBytes, getBytes } = await import("firebase/storage");
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-stp", storage: { rules: fs.readFileSync(path.join(process.cwd(), "storage.rules"), "utf8") } });
});
after(async () => { await env?.cleanup(); });

async function seedObject(objectPath) {
  await env.withSecurityRulesDisabled(async context => {
    await uploadBytes(ref(context.storage(), objectPath), new Uint8Array([1, 2, 3, 4]));
  });
}

test("profile and forum images cannot be read or written directly by clients", async () => {
  const paths = ["avatars/member-a/avatar.png", "profile-covers/member-a/cover.png", "forum-images/member-a/post.png"];
  for (const objectPath of paths) await seedObject(objectPath);
  const storage = env.authenticatedContext("member-a", { email_verified: true }).storage();
  for (const objectPath of paths) {
    await assertFails(uploadBytes(ref(storage, objectPath), new Uint8Array([9, 8, 7])));
    await assertFails(getBytes(ref(storage, objectPath)));
  }
});

test("private attachments cannot be read or written directly by clients", async () => {
  const objectPath = "attachments/member-a/file.png";
  await seedObject(objectPath);
  const storage = env.authenticatedContext("member-a", { email_verified: true }).storage();
  await assertFails(uploadBytes(ref(storage, objectPath), new Uint8Array([9, 8, 7])));
  await assertFails(getBytes(ref(storage, objectPath)));
  const anonymous = env.unauthenticatedContext().storage();
  await assertFails(getBytes(ref(anonymous, objectPath)));
});

test("client access to news image objects is denied", async () => {
  const objectPath = "news-images/news.png";
  await seedObject(objectPath);
  const memberStorage = env.authenticatedContext("member-a", { email_verified: true }).storage();
  await assertFails(uploadBytes(ref(memberStorage, objectPath), new Uint8Array([9, 8, 7])));
  await assertFails(getBytes(ref(memberStorage, objectPath)));
});
