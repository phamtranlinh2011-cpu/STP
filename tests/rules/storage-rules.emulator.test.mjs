import test, { before, after } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const requireTools = createRequire(path.join(process.env.STP_RULES_TEST_TOOLS_DIR || process.cwd(), "package.json"));
const { initializeTestEnvironment, assertFails, assertSucceeds } = requireTools("@firebase/rules-unit-testing");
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

test("verified owners can upload and verified members can read profile and forum images", async () => {
  const paths = ["avatars/member-a/avatar.png", "profile-covers/member-a/cover.png", "forum-images/member-a/post.png"];
  const storage = env.authenticatedContext("member-a", { email_verified: true }).storage();
  for (const objectPath of paths) {
    await assertSucceeds(uploadBytes(ref(storage, objectPath), new Uint8Array([9, 8, 7]), { contentType: "image/png" }));
    await assertSucceeds(getBytes(ref(storage, objectPath)));
  }
  const other = env.authenticatedContext("member-b", { email_verified: true }).storage();
  await assertFails(uploadBytes(ref(other, "avatars/member-a/hack.png"), new Uint8Array([9, 8, 7]), { contentType: "image/png" }));
  const anonymous = env.unauthenticatedContext().storage();
  await assertFails(getBytes(ref(anonymous, "avatars/member-a/avatar.png")));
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
