import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const requireTools = createRequire(path.join(process.env.STP_RULES_TEST_TOOLS_DIR || process.cwd(), "package.json"));
const { initializeTestEnvironment, assertSucceeds, assertFails } = requireTools("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, serverTimestamp } = await import("firebase/firestore");

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-stp",
    firestore: { rules: fs.readFileSync(path.join(process.cwd(), "firestore.rules"), "utf8") },
    storage: { rules: fs.readFileSync(path.join(process.cwd(), "storage.rules"), "utf8") },
  });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "users/member-a"), { fullName: "Member A", username: "member_a", role: "member", status: "active", bio: "", createdAt: new Date(), preferences: { theme: "light", locale: "vi" }, profileVisibility: "members" });
    await setDoc(doc(db, "privateUsers/member-a"), { verificationStatus: "verified", termsAcceptedAt: new Date(), studentId: "A001" });
    await setDoc(doc(db, "users/member-b"), { fullName: "Member B", username: "member_b", role: "member", status: "active", bio: "", createdAt: new Date(), preferences: { theme: "light", locale: "vi" }, profileVisibility: "private" });
    await setDoc(doc(db, "privateUsers/member-b"), { verificationStatus: "verified", termsAcceptedAt: new Date(), studentId: "A002" });
    await setDoc(doc(db, "publicProfiles/000002"), { uid: "member-b", memberId: "000002", fullName: "Member B", username: "member_b", profileVisibility: "private" });
    await setDoc(doc(db, "users/member-c"), { fullName: "Suspended Member", username: "member_c", role: "member", status: "suspended", bio: "", createdAt: new Date(), preferences: { theme: "light", locale: "vi" } });
    await setDoc(doc(db, "privateUsers/member-c"), { verificationStatus: "verified", termsAcceptedAt: new Date(), studentId: "A003" });
    await setDoc(doc(db, "notifications/member-b-note"), { uid: "member-b", title: "Private", body: "Private notification", isRead: false, createdAt: new Date() });
    await setDoc(doc(db, "forumReactions/post-1_member-a"), { uid: "member-a", postId: "post-1", createdAt: new Date() });
    await setDoc(doc(db, "forumReactions/post-1_member-b"), { uid: "member-b", postId: "post-1", createdAt: new Date() });
  });
});

test("active member can read own profile but cannot read another private profile", async () => {
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(db, "users/member-a")));
  await assertFails(getDoc(doc(db, "publicProfiles/000002")));
  const outsider = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(outsider, "privateUsers/member-a")));
});

test("member cannot self-assign admin privileges or write server-owned reactions", async () => {
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertFails(setDoc(doc(db, "admins/member-a"), { role: "super_admin" }));
  await assertFails(setDoc(doc(db, "forumReactions/member-a_post-1"), { uid: "member-a", postId: "post-1", createdAt: serverTimestamp() }));
});

test("verified member can submit a valid report without changing its moderation status", async () => {
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertSucceeds(setDoc(doc(db, "reports/report-1"), { reporterId: "member-a", targetId: "post-1", targetType: "forumPost", reason: "Spam and misleading content", status: "open", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, "reports/report-2"), { reporterId: "member-a", targetId: "post-1", targetType: "forumPost", reason: "Spam and misleading content", status: "resolved", createdAt: serverTimestamp() }));
});


test("suspended members cannot create community content", async () => {
  const db = env.authenticatedContext("member-c", { email_verified: true }).firestore();
  await assertFails(setDoc(doc(db, "forumPosts/suspended-post"), {
    title: "Suspended post title", content: "This content should be rejected by security rules.", category: "Study",
    authorId: "member-c", authorName: "Suspended Member", createdAt: serverTimestamp(), status: "published", reactionCount: 0,
  }));
});

test("members cannot read another member's private notification", async () => {
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertFails(getDoc(doc(db, "notifications/member-b-note")));
});

test("member cannot modify protected account role or status", async () => {
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertFails(setDoc(doc(db, "users/member-a"), {
    fullName: "Member A", username: "member_a", role: "super_admin", status: "active", bio: "", createdAt: new Date(), preferences: { theme: "light", locale: "vi" },
  }));
});


test("members can read only their own forum reaction documents", async () => {
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(db, "forumReactions/post-1_member-a")));
  await assertFails(getDoc(doc(db, "forumReactions/post-1_member-b")));
});
