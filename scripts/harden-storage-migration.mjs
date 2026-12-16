import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldPath, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { resolveDatabaseId, resolveStorageBucket } from "./lib/applet-config.mjs";

const apply = process.env.CONFIRM_STORAGE_HARDENING === "YES" || process.argv.includes("--confirm");
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is required.");
const service = JSON.parse(raw);
if (!service.project_id || !service.client_email || !service.private_key) throw new Error("Firebase service account JSON is invalid.");
const app = getApps()[0] || initializeApp({ credential: cert({ projectId: service.project_id, clientEmail: service.client_email, privateKey: service.private_key.replace(/\\n/g, "\n") }) });
const databaseId = resolveDatabaseId();
const db = databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app);
const bucket = getStorage(app).bucket(resolveStorageBucket() || undefined);

function objectPath(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const rawValue = value.trim();
  const valid = path => /^(avatars|profile-covers|forum-images)\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/.test(path);
  if (valid(rawValue)) return rawValue;
  try {
    const url = new URL(rawValue);
    if (!["firebasestorage.googleapis.com", "storage.googleapis.com"].includes(url.hostname)) return null;
    const match = url.pathname.match(/\/o\/([^/]+)$/);
    if (!match) return null;
    const decoded = decodeURIComponent(match[1]);
    return valid(decoded) ? decoded : null;
  } catch { return null; }
}

async function migrateField(reference, data, field, prefix, removeField = false) {
  const path = objectPath(data[field]);
  if (!path) return { changed: false, warning: data[field] ? `Unrecognized ${field} on ${reference.path}` : null };
  if (!path.startsWith(prefix)) return { changed: false, warning: `Ownership/path mismatch for ${reference.path}` };
  const file = bucket.file(path);
  const [exists] = await file.exists();
  if (!exists) return { changed: false, warning: `Missing storage object ${path}` };
  const [metadata] = await file.getMetadata();
  const tokens = metadata.metadata?.firebaseStorageDownloadTokens;
  if (apply && tokens) {
    const nextMetadata = { ...(metadata.metadata || {}) };
    delete nextMetadata.firebaseStorageDownloadTokens;
    await file.setMetadata({ metadata: nextMetadata });
  }
  if (apply) {
    const update = { [field]: path, updatedAt: FieldValue.serverTimestamp() };
    if (removeField) update.imageUrl = FieldValue.delete();
    await reference.update(update);
  }
  return { changed: true, revokedToken: Boolean(tokens), path };
}

let scanned = 0, changed = 0, revoked = 0, warnings = 0;
const report = [];
async function forEachDocument(collectionName, callback) {
  let cursor = null;
  while (true) {
    let page = db.collection(collectionName).orderBy(FieldPath.documentId()).limit(300);
    if (cursor) page = page.startAfter(cursor);
    const snapshot = await page.get();
    if (snapshot.empty) break;
    for (const document of snapshot.docs) await callback(document);
    cursor = snapshot.docs.at(-1);
    if (snapshot.size < 300) break;
  }
}
for (const collectionName of ["users", "publicProfiles"]) {
  await forEachDocument(collectionName, async document => {
    const data = document.data();
    const uid = collectionName === "users" ? document.id : String(data.uid || "");
    if (!uid) return;
    for (const [field, prefix] of [["avatarUrl", `avatars/${uid}/`], ["coverUrl", `profile-covers/${uid}/`]]) {
      if (!data[field]) continue;
      scanned += 1;
      const result = await migrateField(document.ref, data, field, prefix);
      if (result.changed) { changed += 1; if (result.revokedToken) revoked += 1; }
      if (result.warning) { warnings += 1; report.push(result.warning); }
    }
  });
}
await forEachDocument("forumPosts", async document => {
  const data = document.data();
  const uid = String(data.authorId || "");
  if (!uid || !(data.imagePath || data.imageUrl)) return;
  scanned += 1;
  const result = await migrateField(document.ref, { imageUrl: data.imagePath || data.imageUrl }, "imageUrl", `forum-images/${uid}/`, true);
  if (result.changed) {
    changed += 1; if (result.revokedToken) revoked += 1;
    if (apply) await document.ref.update({ imagePath: result.path, imageUrl: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
  }
  if (result.warning) { warnings += 1; report.push(result.warning); }
});
console.log(`Storage hardening ${apply ? "APPLIED" : "DRY RUN"}: scanned=${scanned}, migrated=${changed}, revokedDownloadTokens=${revoked}, warnings=${warnings}.`);
for (const warning of report.slice(0, 100)) console.warn(`WARNING: ${warning}`);
if (!apply) console.log("Review the report, then rerun with CONFIRM_STORAGE_HARDENING=YES. This revokes existing public download-token links for private media.");
