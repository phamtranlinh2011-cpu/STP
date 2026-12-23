import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildCommentThreads,
  formatDateLabel,
  formatDateTimeLabel,
  parseDateValue,
} from "../../src/lib/forum-comments.mjs";

test("parseDateValue and formatDateTimeLabel format Date, ISO, and Firestore timestamps with hours and minutes", () => {
  const sample = new Date(2026, 11, 14, 15, 9, 0);

  assert.equal(parseDateValue(sample)?.getTime(), sample.getTime());
  assert.equal(parseDateValue(sample.getTime())?.getTime(), sample.getTime());
  assert.equal(parseDateValue(sample.toISOString())?.getTime(), sample.getTime());
  assert.equal(parseDateValue({ toDate: () => sample })?.getTime(), sample.getTime());
  assert.equal(parseDateValue({ toMillis: () => sample.getTime() })?.getTime(), sample.getTime());
  assert.equal(
    parseDateValue({ seconds: Math.floor(sample.getTime() / 1000), nanoseconds: 0 })?.getTime(),
    sample.getTime(),
  );
  assert.equal(
    parseDateValue({ _seconds: Math.floor(sample.getTime() / 1000), _nanoseconds: 0 })?.getTime(),
    sample.getTime(),
  );

  assert.equal(parseDateValue(""), null);
  assert.equal(parseDateValue("not-a-date"), null);
  assert.equal(formatDateLabel(null), "—");
  assert.equal(formatDateTimeLabel(undefined), "—");

  const viTime = formatDateTimeLabel(sample, "vi-VN");
  const enTime = formatDateTimeLabel(sample, "en-US");
  assert.match(viTime, /\b15:09\b/);
  assert.match(enTime, /\b15:09\b/);
  assert.match(viTime, /2026/);
  assert.match(enTime, /2026/);
  assert.doesNotMatch(formatDateLabel(sample, "vi-VN"), /\b15:09\b/);
});

test("buildCommentThreads groups direct and nested replies chronologically under their root comment", () => {
  const comments = [
    { id: "r2", postId: "p1", authorId: "u3", authorName: "Chi", content: "Reply to reply", parentCommentId: "r1", createdAt: 3000 },
    { id: "c2", postId: "p1", authorId: "u4", authorName: "Dung", content: "Second root", createdAt: 4000 },
    { id: "r1", postId: "p1", authorId: "u2", authorName: "Binh", content: "First reply", parentCommentId: "c1", createdAt: 2000 },
    { id: "c1", postId: "p1", authorId: "u1", authorName: "An", content: "First root", createdAt: 1000 },
  ];

  const threads = buildCommentThreads(comments);
  assert.equal(threads.length, 2);
  assert.equal(threads[0].comment.id, "c1");
  assert.deepEqual(
    threads[0].replies.map((reply) => reply.id),
    ["r1", "r2"],
  );
  assert.equal(threads[1].comment.id, "c2");
  assert.deepEqual(threads[1].replies, []);
});

test("buildCommentThreads safely promotes orphaned or cyclic replies without dropping them", () => {
  const comments = [
    { id: "orphan", postId: "p1", authorId: "u2", authorName: "Binh", content: "Parent missing", parentCommentId: "deleted-id", createdAt: 1000 },
    { id: "cycA", postId: "p1", authorId: "u1", authorName: "An", content: "Cycle A", parentCommentId: "cycB", createdAt: 2000 },
    { id: "cycB", postId: "p1", authorId: "u3", authorName: "Chi", content: "Cycle B", parentCommentId: "cycA", createdAt: 3000 },
  ];

  const threads = buildCommentThreads(comments);
  assert.equal(threads.length, 3);
  assert.deepEqual(
    threads.map((item) => item.comment.id),
    ["orphan", "cycA", "cycB"],
  );
  assert.deepEqual(buildCommentThreads([]), []);
});

test("forum reply rules, API routes, and notification mapping stay aligned", () => {
  const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  const commentRoute = fs.readFileSync(new URL("../../src/app/api/forum/comment/route.ts", import.meta.url), "utf8");
  const postRoute = fs.readFileSync(new URL("../../src/app/api/forum/post/route.ts", import.meta.url), "utf8");
  const notificationsPage = fs.readFileSync(new URL("../../src/app/(workspace)/notifications/page.tsx", import.meta.url), "utf8");

  assert.match(rules, /function isValidForumCommentUpdate\(data\)[\s\S]*?'parentCommentId'[\s\S]*?'replyToAuthorId'[\s\S]*?'replyToAuthorName'/);
  assert.match(rules, /function isValidForumCommentCreate\(data\)/);
  assert.match(rules, /match \/forumComments\/\{commentId\}[\s\S]*?allow create: if isValidId\(commentId\)[\s\S]*?isVerifiedUser\(\)[\s\S]*?isValidForumCommentCreate\(incoming\(\)\)[\s\S]*?memberName\(request\.auth\.uid\)/);
  assert.match(rules, /match \/forumComments\/\{commentId\}[\s\S]*?incoming\(\)\.parentCommentId == existing\(\)\.parentCommentId/);
  assert.match(rules, /function isValidNotificationCreate\(data\)[\s\S]*?'forumComment'/);

  assert.match(commentRoute, /parentCommentId/);
  assert.match(commentRoute, /targetType:\s*"forumComment"/);
  assert.match(postRoute, /data\.targetType\s*===\s*"forumComment"/);
  assert.match(notificationsPage, /item\.targetType === "forumComment"/);
});

test("forum comments support author editing and author/admin cascade deletion via /api/forum/comment", () => {
  const commentRoute = fs.readFileSync(new URL("../../src/app/api/forum/comment/route.ts", import.meta.url), "utf8");
  const forumPage = fs.readFileSync(new URL("../../src/app/(workspace)/forum/page.tsx", import.meta.url), "utf8");

  assert.match(commentRoute, /export async function PATCH\(/);
  assert.match(commentRoute, /export async function DELETE\(/);
  assert.match(commentRoute, /forum-comment-edit/);
  assert.match(commentRoute, /forum-comment-delete/);
  assert.match(commentRoute, /deleteMatchingBySingleField\(db,\s*"forumComments",\s*"parentCommentId",\s*commentId\)/);
  assert.match(commentRoute, /auditLogs/);

  assert.match(forumPage, /submitEditComment/);
  assert.match(forumPage, /executeDeleteComment/);
  assert.match(forumPage, /method:\s*"PATCH"/);
  assert.match(forumPage, /method:\s*"DELETE"/);
  assert.match(forumPage, /deletingComment/);
});

