import test, { before, after } from "node:test";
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

test("all direct client reads and writes to Storage are denied (server-mediated upload only)", async () => {
  const paths = [
    "avatars/member-a/avatar.webp",
    "profile-covers/member-a/cover.webp",
    "forum-images/member-a/post.webp",
    "attachments/member-a/file.png",
    "news-images/news.png",
  ];
  for (const objectPath of paths) {
    await seedObject(objectPath);
  }
  const ownerStorage = env.authenticatedContext("member-a", { email_verified: true }).storage();
  const otherStorage = env.authenticatedContext("member-b", { email_verified: true }).storage();
  const anonymous = env.unauthenticatedContext().storage();

  for (const objectPath of paths) {
    await assertFails(uploadBytes(ref(ownerStorage, objectPath), new Uint8Array([9, 8, 7]), { contentType: "image/png" }));
    await assertFails(getBytes(ref(ownerStorage, objectPath)));
    await assertFails(uploadBytes(ref(otherStorage, objectPath), new Uint8Array([9, 8, 7]), { contentType: "image/png" }));
    await assertFails(getBytes(ref(otherStorage, objectPath)));
    await assertFails(getBytes(ref(anonymous, objectPath)));
  }
});
