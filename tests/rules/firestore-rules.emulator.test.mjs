import test, { before, after, beforeEach } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const requireTools = createRequire(path.join(process.env.STP_RULES_TEST_TOOLS_DIR || process.cwd(), "package.json"));
const { initializeTestEnvironment, assertSucceeds, assertFails } = requireTools("@firebase/rules-unit-testing");
const { deleteDoc, doc, getDoc, setDoc, updateDoc, serverTimestamp, writeBatch } = await import("firebase/firestore");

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
    await setDoc(doc(db, "privateUsers/member-a"), { email: "member-a@gmail.com", verificationStatus: "pending_review", termsVersion: "2026-12-08", termsAcceptedAt: new Date(), studentId: "52200001" });
    await setDoc(doc(db, "users/member-b"), { fullName: "Member B", username: "member_b", role: "member", status: "active", bio: "", createdAt: new Date(), preferences: { theme: "light", locale: "vi" }, profileVisibility: "private" });
    await setDoc(doc(db, "privateUsers/member-b"), { email: "member-b@gmail.com", verificationStatus: "pending_review", termsVersion: "2026-12-08", termsAcceptedAt: new Date(), studentId: "52200002" });
    await setDoc(doc(db, "publicProfiles/000002"), { uid: "member-b", memberId: "000002", fullName: "Member B", username: "member_b", profileVisibility: "private" });
    await setDoc(doc(db, "users/member-c"), { fullName: "Suspended Member", username: "member_c", role: "member", status: "suspended", bio: "", createdAt: new Date(), preferences: { theme: "light", locale: "vi" } });
    await setDoc(doc(db, "privateUsers/member-c"), { email: "member-c@gmail.com", verificationStatus: "pending_review", termsVersion: "2026-12-08", termsAcceptedAt: new Date(), studentId: "52200003" });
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

test("direct client report writes are denied because reports go through /api/reports", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "forumPosts/post-1"), {
      title: "Published Post Title",
      content: "Published forum post body with sufficient length.",
      category: "Học tập",
      authorId: "member-b",
      authorName: "Member B",
      status: "published",
      reactionCount: 0,
      createdAt: new Date(),
    });
  });
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertFails(setDoc(doc(db, "reports/report-1"), { reporterId: "member-a", targetId: "post-1", targetType: "forumPost", reason: "Spam and misleading content", status: "open", createdAt: serverTimestamp() }));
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

test("verified member without mustChangePassword claim and bootstrapped super admin can access own bookmarks, notifications, profiles, and admin materials", async () => {
  const { collection, getDocs, query, where } = await import("firebase/firestore");
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "publicProfiles/000001"), {
      uid: "member-a", memberId: "000001", fullName: "Member A", username: "member_a",
      bio: "", role: "member", emailVerified: true, profileVisibility: "members", createdAt: new Date(),
    });
    await setDoc(doc(adminDb, "bookmarks/member-a_tool_tool-1"), {
      uid: "member-a", itemId: "tool-1", itemType: "tool", title: "Tool 1", path: "/tools", createdAt: new Date(),
    });
    await setDoc(doc(adminDb, "notifications/member-a-note"), {
      uid: "member-a", title: "Welcome", body: "Welcome to STP", isRead: false, createdAt: new Date(),
    });
    await setDoc(doc(adminDb, "materials/mat-pending"), {
      title: "Pending notes", summary: "Summary of pending study material", category: "Programming",
      authorId: "member-a", authorName: "Member A", status: "pending", createdAt: new Date(),
    });
  });

  const memberDb = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(memberDb, "publicProfiles/000001")));
  await assertSucceeds(getDocs(query(collection(memberDb, "bookmarks"), where("uid", "==", "member-a"))));
  await assertSucceeds(getDocs(query(collection(memberDb, "notifications"), where("uid", "==", "member-a"))));
  await assertFails(getDocs(collection(memberDb, "materials")));

  const superDb = env.authenticatedContext("bootstrapped-super", {
    email: "deffqsqw@gmail.com",
    email_verified: true,
  }).firestore();
  await assertSucceeds(getDocs(collection(superDb, "materials")));
});

test("counters/memberId allows guest read, rejects arbitrary writes, and permits atomic sequential onboarding", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "counters/memberId"), {
      current: 10,
      lastMemberId: "000010",
      updatedAt: new Date(),
    });
  });

  const guestDb = env.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(guestDb, "counters/memberId")));

  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(db, "counters/memberId")));
  await assertFails(setDoc(doc(db, "counters/memberId"), {
    current: 999999,
    lastMemberId: "999999",
    updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(db, "counters/memberId"), {
    current: 11,
    lastMemberId: "000011",
    updatedAt: serverTimestamp(),
  }));

  const newDb = env.authenticatedContext("member-seq", {
    email: "member-seq@gmail.com",
    email_verified: true,
  }).firestore();
  const batch = writeBatch(newDb);
  batch.set(doc(newDb, "privateUsers/member-seq"), {
    email: "member-seq@gmail.com",
    studentId: "EXT-MEMBERSEQ",
    verificationStatus: "email_verified",
    termsVersion: "2026-12-08",
    termsAcceptedAt: serverTimestamp(),
  });
  batch.set(doc(newDb, "users/member-seq"), {
    memberId: "000011",
    fullName: "Member Seq",
    username: "member_seq",
    role: "member",
    rank: "free",
    status: "active",
    bio: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    emailVerifiedAt: serverTimestamp(),
    preferences: { theme: "light", locale: "vi" },
    profileVisibility: "members",
  });
  batch.set(doc(newDb, "publicProfiles/000011"), {
    uid: "member-seq",
    memberId: "000011",
    fullName: "Member Seq",
    username: "member_seq",
    bio: "",
    role: "member",
    rank: "free",
    emailVerified: true,
    profileVisibility: "members",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(newDb, "counters/memberId"), {
    current: 11,
    lastMemberId: "000011",
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(batch.commit());
});

test("only super admins can grant student_verified; members cannot self-grant student verification or use EXT IDs for pending_review", async () => {
  const memberDb = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertFails(setDoc(doc(memberDb, "privateUsers/member-a"), {
    email: "member-a@gmail.com",
    studentId: "52200001",
    verificationStatus: "student_verified",
    termsVersion: "2026-12-08",
    termsAcceptedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(memberDb, "privateUsers/member-d"), {
    email: "member-d@gmail.com",
    studentId: "EXT-MEMBERD",
    verificationStatus: "pending_review",
    termsVersion: "2026-12-08",
    termsAcceptedAt: serverTimestamp(),
  }));

  const dDb = env.authenticatedContext("member-d", { email_verified: true }).firestore();
  await assertFails(setDoc(doc(dDb, "privateUsers/member-d"), {
    email: "member-d@gmail.com",
    studentId: "EXT-MEMBERD",
    verificationStatus: "pending_review",
    termsVersion: "2026-12-08",
    termsAcceptedAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(dDb, "privateUsers/member-d"), {
    email: "member-d@gmail.com",
    studentId: "EXT-MEMBERD",
    verificationStatus: "email_verified",
    termsVersion: "2026-12-08",
    termsAcceptedAt: serverTimestamp(),
  }));

  const superDb = env.authenticatedContext("bootstrapped-super", {
    email: "deffqsqw@gmail.com",
    email_verified: true,
  }).firestore();
  await assertSucceeds(updateDoc(doc(superDb, "privateUsers/member-a"), {
    verificationStatus: "student_verified",
    studentVerifiedAt: serverTimestamp(),
    studentVerifiedBy: "bootstrapped-super",
  }));
});

test("clientUsernameClaims and clientStudentIdClaims deny all client reads and writes", async () => {
  const claimId = "a".repeat(64);
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertFails(getDoc(doc(db, `clientUsernameClaims/${claimId}`)));
  await assertFails(getDoc(doc(db, `clientStudentIdClaims/${claimId}`)));
  await assertFails(setDoc(doc(db, `clientUsernameClaims/${claimId}`), { uid: "member-a", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, `clientStudentIdClaims/${claimId}`), { uid: "member-a", createdAt: serverTimestamp() }));
});

test("social get rules block cross-user existence oracles even on non-existent documents", async () => {
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  // Own relationships (even non-existent) succeed
  await assertSucceeds(getDoc(doc(db, "forumReactions/post-missing_member-a")));
  await assertSucceeds(getDoc(doc(db, "userBlocks/member-a_member-b")));
  await assertSucceeds(getDoc(doc(db, "follows/member-a_member-b")));
  await assertSucceeds(getDoc(doc(db, "follows/member-b_member-a")));

  // Third-party probes on private relationships fail; verified members can read follows for profile counts.
  await assertFails(getDoc(doc(db, "forumReactions/post-missing_member-b")));
  await assertFails(getDoc(doc(db, "userBlocks/member-b_member-a")));
  await assertFails(getDoc(doc(db, "userBlocks/member-b_member-c")));
  await assertSucceeds(getDoc(doc(db, "follows/member-b_member-c")));
});

test("members can only perform validated self-scoped social writes and never mutate counters, usernames, or rateLimits", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "users/member-a"), {
      uid: "member-a", memberId: "000001", fullName: "Member A", username: "member_a",
      bio: "", role: "member", rank: "free", status: "active", emailVerified: true, profileVisibility: "members", createdAt: new Date(),
    });
    await setDoc(doc(adminDb, "forumPosts/post-1"), {
      title: "Published Post Title",
      content: "Published forum post body with sufficient length.",
      category: "Học tập",
      authorId: "member-b",
      authorName: "Member B",
      status: "published",
      reactionCount: 0,
      createdAt: new Date(),
    });
    await setDoc(doc(adminDb, "publicProfiles/000001"), {
      uid: "member-a", memberId: "000001", fullName: "Member A", username: "member_a",
      bio: "", role: "member", rank: "free", emailVerified: true, profileVisibility: "members", createdAt: new Date(),
    });
  });

  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  // Standalone reaction create without incrementing reactionCount must fail.
  await assertFails(setDoc(doc(db, "forumReactions/post-1_member-a"), { uid: "member-a", postId: "post-1", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, "forumReactions/post-1_member-b"), { uid: "member-b", postId: "post-1", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, "forumPosts/post-1"), { reactionCount: 5 }, { merge: true }));

  // Atomic like (+1) succeeds, standalone delete without decrement fails, atomic unlike (-1) succeeds.
  const likeBatch = writeBatch(db);
  likeBatch.set(doc(db, "forumReactions/post-1_member-a"), { uid: "member-a", postId: "post-1", createdAt: serverTimestamp() });
  likeBatch.update(doc(db, "forumPosts/post-1"), { reactionCount: 1 });
  await assertSucceeds(likeBatch.commit());
  await assertFails(deleteDoc(doc(db, "forumReactions/post-1_member-a")));
  const unlikeBatch = writeBatch(db);
  unlikeBatch.delete(doc(db, "forumReactions/post-1_member-a"));
  unlikeBatch.update(doc(db, "forumPosts/post-1"), { reactionCount: 0 });
  await assertSucceeds(unlikeBatch.commit());

  // Direct client comment creation and bookmark creation must fail (server-mediated APIs enforce rate limits and quotas).
  await assertFails(setDoc(doc(db, "forumComments/comment-direct-1"), {
    postId: "post-1", authorId: "member-a", authorName: "Member A", content: "Direct client comment", createdAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(db, "forumComments/comment-spoof-1"), {
    postId: "post-1", authorId: "member-a", authorName: "Spoofed Name", content: "Direct client comment", createdAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(db, "bookmarks/member-a_tool_tool-99"), {
    uid: "member-a", itemId: "tool-99", itemType: "tool", title: "Direct Bookmark", path: "/tools", createdAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(db, "follows/member-a_member-b"), { followerUid: "member-a", followingUid: "member-b", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, "follows/member-a_member-a"), { followerUid: "member-a", followingUid: "member-a", createdAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db, "userBlocks/member-a_member-b"), { blockerUid: "member-a", blockedUid: "member-b", createdAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db, "users/member-a"), { fullName: "Updated Name", updatedAt: serverTimestamp() }, { merge: true }));
  await assertSucceeds(setDoc(doc(db, "users/member-a"), { bio: "Updated Bio", updatedAt: serverTimestamp() }, { merge: true }));
  await assertFails(setDoc(doc(db, "users/member-a"), { username: "hacked_name", updatedAt: serverTimestamp() }, { merge: true }));
  await assertSucceeds(setDoc(doc(db, "publicProfiles/000001"), { fullName: "Updated Name", updatedAt: serverTimestamp() }, { merge: true }));
  await assertFails(setDoc(doc(db, "publicProfiles/000001"), { username: "hacked_name", updatedAt: serverTimestamp() }, { merge: true }));
  await assertFails(getDoc(doc(db, "rateLimits/limit-1")));
  await assertFails(setDoc(doc(db, "rateLimits/limit-1"), { count: 0, blockedUntil: 0 }));

  // Owner can still update allowed settings fields on their own profile.
  await assertSucceeds(setDoc(doc(db, "users/member-a"), { profileVisibility: "private", updatedAt: serverTimestamp() }, { merge: true }));
});

test("regular verified members cannot spoof notifications directly to another user", async () => {
  const db = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  await assertFails(setDoc(doc(db, "notifications/spoofed-1"), {
    uid: "member-b",
    title: "Fake like",
    body: "Spoofed payload",
    isRead: false,
    type: "like",
    actorUid: "member-a",
    createdAt: serverTimestamp(),
  }));
});

test("donationTransparency and donationLedger allow public reads of published docs and admin-only writes", async () => {
  const { collection, getDocs, query, where } = await import("firebase/firestore");
  const guestDb = env.unauthenticatedContext().firestore();
  const memberDb = env.authenticatedContext("member-a", { email_verified: true }).firestore();
  const superDb = env.authenticatedContext("bootstrapped-super", {
    email: "deffqsqw@gmail.com",
    email_verified: true,
  }).firestore();

  // Guest can check summary doc even before creation without permission error
  await assertSucceeds(getDoc(doc(guestDb, "donationTransparency/summary")));

  // Regular member cannot write summary or ledger
  await assertFails(setDoc(doc(memberDb, "donationTransparency/summary"), {
    status: "published",
    purpose: "Tampered purpose",
    monthlyTargetVnd: 550000,
    activeMonthKey: "2026-12",
    monthlyReceivedVnd: 100000,
    totalReceivedVnd: 100000,
    totalUsedVnd: 0,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(memberDb, "donationLedger/entry-1"), {
    status: "published",
    operation: "add_received",
    amountVnd: 100000,
    monthKey: "2026-12",
    note: "Fake",
    createdAt: serverTimestamp(),
  }));

  // Admin can create/update summary and append ledger entry, but cannot update existing ledger entry
  await assertSucceeds(setDoc(doc(superDb, "donationTransparency/summary"), {
    status: "published",
    purpose: "Duy trì vận hành máy chủ STP",
    monthlyTargetVnd: 550000,
    activeMonthKey: "2026-12",
    monthlyReceivedVnd: 100000,
    totalReceivedVnd: 100000,
    totalUsedVnd: 0,
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(superDb, "donationLedger/entry-1"), {
    status: "published",
    operation: "add_received",
    amountVnd: 100000,
    monthKey: "2026-12",
    note: "MoMo donation",
    createdAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(superDb, "donationLedger/entry-1"), {
    status: "published",
    operation: "add_received",
    amountVnd: 500000,
    monthKey: "2026-12",
    note: "Altered",
    createdAt: serverTimestamp(),
  }));

  // Guests can read published summary and published ledger entries
  await assertSucceeds(getDoc(doc(guestDb, "donationTransparency/summary")));
  await assertSucceeds(getDocs(query(collection(guestDb, "donationLedger"), where("status", "==", "published"))));
});

