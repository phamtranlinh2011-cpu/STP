import { createHash, createHmac } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldPath, FieldValue, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { resolveDatabaseId, resolveStorageBucket } from "./lib/applet-config.mjs";

if (process.env.CONFIRM_ACCOUNT_DELETIONS !== "YES" && !process.argv.includes("--confirm")) {
  throw new Error("Set CONFIRM_ACCOUNT_DELETIONS=YES after reviewing approved requests. This operation is irreversible.");
}
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const hashSecret = process.env.IDENTIFIER_HASH_SECRET;
if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is required.");
if (!hashSecret || hashSecret.length < 32) throw new Error("IDENTIFIER_HASH_SECRET must contain at least 32 characters.");
const service = JSON.parse(raw);
if (!service.project_id || !service.client_email || !service.private_key) throw new Error("Firebase service account JSON is invalid.");
const app = getApps()[0] || initializeApp({ credential: cert({ projectId: service.project_id, clientEmail: service.client_email, privateKey: service.private_key.replace(/\\n/g, "\n") }) });
const databaseId = resolveDatabaseId();
const db = databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app);
const auth = getAuth(app);
const bucketName = resolveStorageBucket();
const bucket = getStorage(app).bucket(bucketName || undefined);
const hash = value => createHmac("sha256", hashSecret).update(value).digest("hex");
const canonicalGmail = email => {
  const [local, domain] = String(email || "").toLowerCase().split("@");
  if (domain !== "gmail.com") return String(email || "").toLowerCase();
  return `${local.split("+")[0].replace(/\./g, "")}@gmail.com`;
};

async function deleteQuery(collectionName, field, value) {
  let deleted = 0;
  while (true) {
    const snapshot = await db.collection(collectionName).where(field, "==", value).limit(400).get();
    if (snapshot.empty) break;
    const batch = db.batch();
    for (const document of snapshot.docs) batch.delete(document.ref);
    await batch.commit();
    deleted += snapshot.size;
    if (snapshot.size < 400) break;
  }
  return deleted;
}

async function deleteQueryByFields(collectionName, filters) {
  let deleted = 0;
  while (true) {
    let query = db.collection(collectionName);
    for (const [field, value] of filters) query = query.where(field, "==", value);
    const snapshot = await query.limit(400).get();
    if (snapshot.empty) break;
    const batch = db.batch();
    for (const document of snapshot.docs) batch.delete(document.ref);
    await batch.commit();
    deleted += snapshot.size;
    if (snapshot.size < 400) break;
  }
  return deleted;
}

async function anonymizeQuery(collectionName, field, value, updates) {
  let changed = 0;
  while (true) {
    const snapshot = await db.collection(collectionName).where(field, "==", value).orderBy(FieldPath.documentId()).limit(400).get();
    if (snapshot.empty) break;
    const batch = db.batch();
    for (const document of snapshot.docs) batch.update(document.ref, updates);
    await batch.commit();
    changed += snapshot.size;
    if (snapshot.size < 400) break;
  }
  return changed;
}

async function removeMemberReactions(uid) {
  let removed = 0;
  while (true) {
    const snapshot = await db.collection("forumReactions").where("uid", "==", uid).orderBy(FieldPath.documentId()).limit(100).get();
    if (snapshot.empty) break;
    const reactions = snapshot.docs;
    const removedInTransaction = await db.runTransaction(async transaction => {
      // Re-read each reaction inside the transaction. If another deletion worker
      // already removed one, it must not decrement post/owner counters twice.
      const freshReactions = await Promise.all(reactions.map(reaction => transaction.get(reaction.ref)));
      const activeReactions = reactions.filter((_, index) => freshReactions[index].exists);
      if (activeReactions.length === 0) return 0;
      const postIds = [...new Set(activeReactions.map(item => String(item.get("postId") || "")).filter(Boolean))];
      const postRefs = postIds.map(id => db.collection("forumPosts").doc(id));
      const posts = await Promise.all(postRefs.map(reference => transaction.get(reference)));
      const postById = new Map(posts.map(post => [post.id, post]));
      const ownerIds = [...new Set(posts.filter(post => post.exists && post.get("authorId") && post.get("authorId") !== uid).map(post => String(post.get("authorId"))))];
      const ownerRefs = ownerIds.map(id => db.collection("users").doc(id));
      const owners = await Promise.all(ownerRefs.map(reference => transaction.get(reference)));
      const ownerById = new Map(owners.map(owner => [owner.id, owner]));
      const postCounts = new Map();
      const ownerCounts = new Map();
      for (const reaction of activeReactions) {
        const postId = String(reaction.get("postId") || "");
        const post = postById.get(postId);
        if (!post?.exists || String(post.get("authorId") || "") === uid) continue;
        postCounts.set(postId, (postCounts.get(postId) || 0) + 1);
        const ownerId = String(post.get("authorId") || "");
        if (ownerId) ownerCounts.set(ownerId, (ownerCounts.get(ownerId) || 0) + 1);
      }
      for (const [postId, count] of postCounts) {
        const post = postById.get(postId);
        transaction.update(post.ref, { reactionCount: Math.max(0, Number(post.get("reactionCount") || 0) - count) });
      }
      for (const [ownerId, count] of ownerCounts) {
        const owner = ownerById.get(ownerId);
        if (owner?.exists) transaction.update(owner.ref, { receivedLikesCount: Math.max(0, Number(owner.get("receivedLikesCount") || 0) - count), updatedAt: FieldValue.serverTimestamp() });
      }
      for (const reaction of activeReactions) transaction.delete(reaction.ref);
      return activeReactions.length;
    });
    removed += removedInTransaction;
    if (snapshot.size < 100) break;
  }
  return removed;
}

async function deleteAuthoredComments(uid) {
  let deleted = 0;
  while (true) {
    const snapshot = await db.collection("forumComments").where("authorId", "==", uid).orderBy(FieldPath.documentId()).limit(200).get();
    if (snapshot.empty) break;
    for (const comment of snapshot.docs) await deleteQuery("reports", "targetId", comment.id);
    const batch = db.batch();
    for (const comment of snapshot.docs) batch.delete(comment.ref);
    await batch.commit();
    deleted += snapshot.size;
    if (snapshot.size < 200) break;
  }
  return deleted;
}

async function deleteAuthoredMaterials(uid) {
  let deleted = 0;
  while (true) {
    const snapshot = await db.collection("materials").where("authorId", "==", uid).orderBy(FieldPath.documentId()).limit(200).get();
    if (snapshot.empty) break;
    for (const material of snapshot.docs) {
      await deleteQuery("reports", "targetId", material.id);
      await deleteQueryByFields("bookmarks", [["itemId", material.id], ["itemType", "material"]]);
    }
    const batch = db.batch();
    for (const material of snapshot.docs) batch.delete(material.ref);
    await batch.commit();
    deleted += snapshot.size;
    if (snapshot.size < 200) break;
  }
  return deleted;
}

async function deleteAccount(requestDocument) {
  const uid = requestDocument.id;
  const requestRef = requestDocument.ref;
  const lock = await db.runTransaction(async transaction => {
    const current = await transaction.get(requestRef);
    if (!current.exists || !["approved", "failed"].includes(String(current.get("status")))) return false;
    transaction.update(requestRef, { status: "processing", startedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), attempts: FieldValue.increment(1) });
    return true;
  });
  if (!lock) return false;

  try {
    const [accountResult, privateSnapshot, userSnapshot, adminSnapshot] = await Promise.all([
      auth.getUser(uid).catch(error => error?.code === "auth/user-not-found" ? null : Promise.reject(error)),
      db.collection("privateUsers").doc(uid).get(),
      db.collection("users").doc(uid).get(),
      db.collection("admins").doc(uid).get(),
    ]);
    if (adminSnapshot.exists) throw new Error("ADMIN_MUST_BE_DEMOTED_BEFORE_DELETION");
    if (accountResult) {
      await auth.updateUser(uid, { disabled: true });
      await auth.revokeRefreshTokens(uid);
    }
    const privateData = privateSnapshot.data() || {};
    const userData = userSnapshot.data() || {};
    while (true) {
      const posts = await db.collection("forumPosts").where("authorId", "==", uid).orderBy(FieldPath.documentId()).limit(150).get();
      if (posts.empty) break;
      for (const post of posts.docs) {
        await deleteQueryByFields("reports", [["targetId", post.id], ["targetType", "forumPost"]]);
        await deleteQuery("forumReactions", "postId", post.id);
        await deleteQueryByFields("bookmarks", [["itemId", post.id], ["itemType", "forumPost"]]);
        while (true) {
          const comments = await db.collection("forumComments").where("postId", "==", post.id).orderBy(FieldPath.documentId()).limit(200).get();
          if (comments.empty) break;
          for (const comment of comments.docs) await deleteQuery("reports", "targetId", comment.id);
          const batch = db.batch();
          for (const comment of comments.docs) batch.delete(comment.ref);
          await batch.commit();
          if (comments.size < 200) break;
        }
      }
      const batch = db.batch();
      for (const post of posts.docs) batch.delete(post.ref);
      await batch.commit();
      if (posts.size < 150) break;
    }

    // Remove reports aimed at this profile and remove the member's reactions
    // while keeping other authors' reaction counters consistent.
    const targetReports = await deleteQuery("reports", "targetId", uid);
    const removedReactions = await removeMemberReactions(uid);
    const removedComments = await deleteAuthoredComments(uid);
    const removedMaterials = await deleteAuthoredMaterials(uid);
    const counts = { profileReports: targetReports, forumReactions: removedReactions, authoredComments: removedComments, authoredMaterials: removedMaterials };
    for (const [collectionName, field, value] of [
      ["forumPosts", "authorId", uid],
      ["notifications", "uid", uid], ["reports", "reporterId", uid],
      ["follows", "followerUid", uid], ["follows", "followingUid", uid],
      ["userBlocks", "blockerUid", uid], ["userBlocks", "blockedUid", uid],
      ["bookmarks", "uid", uid], ["drlRecords", "uid", uid], ["drlScans", "uid", uid],
      ["mediaUploadUsage", "uid", uid], ["mediaSignUsage", "uid", uid], ["aiChatUsage", "uid", uid], ["searchUsage", "uid", uid],
    ]) counts[`${collectionName}.${field}`] = await deleteQuery(collectionName, field, value);

    await anonymizeQuery("notifications", "actorUid", uid, { actorUid: "deleted_member", actorName: "Former member", actorAnonymized: true });
    await anonymizeQuery("auditLogs", "actorUid", uid, { actorUid: `deleted:${hash(uid).slice(0, 16)}`, actorAnonymized: true });

    const removedUpgradeRequest = await db.collection("upgradeRequests").doc(uid).get()
      .then(async (snap) => {
        if (!snap.exists) return 0;
        await snap.ref.delete();
        return 1;
      });
    let removedRedemptions = 0;
    let codeCursor = null;
    while (true) {
      let codesQuery = db.collection("redeemCodes").orderBy(FieldPath.documentId()).limit(200);
      if (codeCursor) codesQuery = codesQuery.startAfter(codeCursor);
      const codesSnap = await codesQuery.get();
      if (codesSnap.empty) break;
      codeCursor = codesSnap.docs[codesSnap.docs.length - 1].id;
      const redemptionRefs = codesSnap.docs.map((codeDoc) => codeDoc.ref.collection("redemptions").doc(uid));
      const redemptionSnaps = await db.getAll(...redemptionRefs);
      const existingRedemptions = redemptionSnaps.filter((snap) => snap.exists);
      if (existingRedemptions.length > 0) {
        const batch = db.batch();
        for (const snap of existingRedemptions) batch.delete(snap.ref);
        await batch.commit();
        removedRedemptions += existingRedemptions.length;
      }
      if (codesSnap.size < 200) break;
    }
    counts.upgradeRequests = removedUpgradeRequest;
    counts.redemptions = removedRedemptions;

    const claimCandidates = [];
    const email = canonicalGmail(privateData.email || accountResult?.email || "");
    const username = String(userData.username || "").toLowerCase();
    const studentId = String(privateData.studentId || "").toUpperCase();
    if (email) {
      claimCandidates.push({ kind: "emailClaims", ref: db.collection("emailClaims").doc(hash(email)) });
    }
    if (username) {
      claimCandidates.push({ kind: "usernameClaims", ref: db.collection("usernameClaims").doc(hash(username)) });
      claimCandidates.push({
        kind: "clientUsernameClaims",
        ref: db.collection("clientUsernameClaims").doc(createHash("sha256").update(username).digest("hex")),
      });
      claimCandidates.push({
        kind: "clientUsernameClaims",
        ref: db.collection("clientUsernameClaims").doc(createHash("sha256").update(`stp-client-username:${username}`).digest("hex")),
      });
    }
    if (studentId) {
      claimCandidates.push({ kind: "studentIdClaims", ref: db.collection("studentIdClaims").doc(hash(studentId)) });
      claimCandidates.push({
        kind: "clientStudentIdClaims",
        ref: db.collection("clientStudentIdClaims").doc(createHash("sha256").update(studentId).digest("hex")),
      });
      claimCandidates.push({
        kind: "clientStudentIdClaims",
        ref: db.collection("clientStudentIdClaims").doc(createHash("sha256").update(`stp-client-student-id:${studentId}`).digest("hex")),
      });
    }
    const candidateMemberId = String(userData.memberId || "").trim();
    if (/^\d{6}$/.test(candidateMemberId) && candidateMemberId !== "000000") {
      claimCandidates.push({ kind: "publicProfiles", ref: db.collection("publicProfiles").doc(candidateMemberId) });
    }

    let claimsDeleted = 0;
    let claimsSkippedMismatch = 0;
    if (claimCandidates.length > 0) {
      const claimSnaps = await db.getAll(...claimCandidates.map((item) => item.ref));
      for (let i = 0; i < claimSnaps.length; i += 1) {
        const snap = claimSnaps[i];
        const candidate = claimCandidates[i];
        if (!snap.exists) continue;
        const ownerUid = String(snap.get("uid") || "");
        if (ownerUid === uid) {
          await db.recursiveDelete(snap.ref);
          claimsDeleted += 1;
        } else {
          claimsSkippedMismatch += 1;
          console.warn(`Skipped deleting ${candidate.kind} doc ${hash(snap.id).slice(0, 10)}… because owner uid does not match ${hash(uid).slice(0, 10)}….`);
        }
      }
    }
    // Also remove any cooldown-reserved or client-onboarding claims still owned by this uid.
    for (const claimCol of ["usernameClaims", "clientUsernameClaims", "clientStudentIdClaims"]) {
      const extraClaims = await db.collection(claimCol).where("uid", "==", uid).limit(50).get();
      for (const snap of extraClaims.docs) {
        if (String(snap.get("uid") || "") === uid) {
          await db.recursiveDelete(snap.ref);
          claimsDeleted += 1;
        }
      }
    }
    counts.claimsDeleted = claimsDeleted;
    counts.claimsSkippedMismatch = claimsSkippedMismatch;

    const references = [
      db.collection("users").doc(uid),
      db.collection("privateUsers").doc(uid),
      db.collection("admins").doc(uid),
      db.collection("pendingRegistrations").doc(uid),
      db.collection("contributionStats").doc(uid),
    ];
    for (const reference of references) await db.recursiveDelete(reference);

    for (const folder of ["avatars", "profile-covers", "forum-images", "attachments"]) {
      await bucket.deleteFiles({ prefix: `${folder}/${uid}/` });
    }
    if (accountResult) await auth.deleteUser(uid);

    const receiptId = `deleted_${hash(uid).slice(0, 48)}`;
    await db.collection("accountDeletionReceipts").doc(receiptId).set({
      uidHash: hash(uid), status: "processed", processedAt: FieldValue.serverTimestamp(),
      requestCreatedAt: requestDocument.get("createdAt") || null, deletedCounts: counts,
      method: "approved-admin-worker",
    });
    await requestRef.delete();
    console.log(`Deleted account ${hash(uid).slice(0, 10)}…`);
    return true;
  } catch (error) {
    await requestRef.set({ status: "failed", failureCode: String(error?.code || "deletion_failed").slice(0, 80), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    throw error;
  }
}

async function recoverStaleRequests() {
  const cutoff = Date.now() - 15 * 60 * 1000;
  const stale = await db.collection("accountDeletionRequests").where("status", "==", "processing").limit(100).get();
  let recovered = 0;
  for (const item of stale.docs) {
    const startedAt = item.get("startedAt");
    const startedMillis = startedAt && typeof startedAt.toDate === "function" ? startedAt.toDate().getTime() : 0;
    if (!startedMillis || startedMillis >= cutoff) continue;
    const changed = await db.runTransaction(async transaction => {
      const latest = await transaction.get(item.ref);
      const latestStart = latest.get("startedAt");
      const latestMillis = latestStart && typeof latestStart.toDate === "function" ? latestStart.toDate().getTime() : 0;
      if (!latest.exists || latest.get("status") !== "processing" || !latestMillis || latestMillis >= cutoff) return false;
      transaction.update(item.ref, {
        status: "failed",
        failureCode: "stale_worker_recovered",
        updatedAt: FieldValue.serverTimestamp(),
      });
      return true;
    });
    if (changed) recovered += 1;
  }
  return recovered;
}

const recovered = await recoverStaleRequests();
if (recovered) console.warn(`Recovered ${recovered} stale account deletion request(s).`);
const requests = await db.collection("accountDeletionRequests").where("status", "in", ["approved", "failed"]).limit(25).get();
let processed = 0;
let failed = 0;
for (const document of requests.docs) {
  try {
    if (await deleteAccount(document)) processed += 1;
  } catch (error) {
    failed += 1;
    const message = String(error?.message || error).replace(/\r?\n/g, " ").slice(0, 200);
    console.error(`::error::Deletion failed for request ${hash(document.id).slice(0, 10)}…: ${message}`);
  }
}
console.log(`Account deletion worker finished: ${processed}/${requests.size} processed, ${failed} failed.`);
if (failed > 0) {
  process.exitCode = 1;
}
