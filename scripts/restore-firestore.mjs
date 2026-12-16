import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";
import { decryptBackup } from "./lib/backup-crypto.mjs";
import { resolveDatabaseId } from "./lib/applet-config.mjs";

const inputPath = process.argv.find((arg, index) => index > 1 && !arg.startsWith("--"));
if (!inputPath) throw new Error("Usage: npm run restore:firestore -- backups/file.stpbackup [--confirm]");
const confirm = process.env.CONFIRM_RESTORE === "YES" || process.argv.includes("--confirm");
const key = process.env.STP_BACKUP_ENCRYPTION_KEY;
if (!key) throw new Error("STP_BACKUP_ENCRYPTION_KEY is required.");
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is required.");
const serviceAccount = JSON.parse(raw);
if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) throw new Error("Service account JSON is missing required fields.");
const app = getApps()[0] || initializeApp({ credential: cert({ projectId: serviceAccount.project_id, clientEmail: serviceAccount.client_email, privateKey: serviceAccount.private_key.replace(/\\n/g, "\n") }) });
const databaseId = resolveDatabaseId();
const db = databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app);
const bytes = await fs.readFile(inputPath);
const digest = createHash("sha256").update(bytes).digest("hex");
const checksumPath = `${inputPath}.sha256`;
const checksumRaw = await fs.readFile(checksumPath, "utf8");
const expected = checksumRaw.trim().split(/\s+/)[0]?.toLowerCase();
if (!/^[a-f0-9]{64}$/.test(expected || "") || expected !== digest) throw new Error("Backup SHA-256 checksum mismatch. Restore cancelled.");
const backup = decryptBackup(JSON.parse(bytes.toString("utf8")), key);
if (backup.format !== "stp-firestore-backup-v2" || backup.projectId !== serviceAccount.project_id) throw new Error("Backup format or Firebase project ID does not match. Restore cancelled.");
if ((backup.databaseId || "(default)") !== databaseId) throw new Error("Backup Firestore database ID does not match the configured target database.");
if (!Array.isArray(backup.collections)) throw new Error("Backup does not contain a collection list.");

function decode(value) {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === "object") {
    if (value.__stpType === "timestamp") return new Timestamp(value.seconds, value.nanoseconds);
    if (value.__stpType === "geopoint") return new GeoPoint(value.latitude, value.longitude);
    if (value.__stpType === "reference") return db.doc(value.path);
    if (value.__stpType === "bytes") return Buffer.from(value.base64, "base64");
    return Object.fromEntries(Object.entries(value).map(([field, entry]) => [field, decode(entry)]));
  }
  return value;
}

let documentCount = 0;
for (const collection of backup.collections) {
  if (!collection || typeof collection.path !== "string" || !Array.isArray(collection.documents)) throw new Error("Invalid backup collection entry.");
  for (const record of collection.documents) {
    if (typeof record.path !== "string" || !record.data || typeof record.data !== "object") throw new Error("Invalid backup document entry.");
    const segments = record.path.split("/");
    if (segments.length < 2 || segments.length % 2 !== 0 || segments.some(part => !part || part === "." || part === "..")) throw new Error(`Unsafe Firestore document path: ${record.path}`);
    documentCount += 1;
  }
}
if (documentCount !== Number(backup.documentCount)) throw new Error("Backup document count mismatch.");
console.log(`Backup validated: ${documentCount} documents, ${backup.collections.length} collection paths, created ${backup.createdAt}.`);
if (!confirm) {
  console.log("DRY RUN ONLY: no Firestore documents were changed. Re-run with --confirm or CONFIRM_RESTORE=YES to merge this backup.");
  process.exit(0);
}

let restored = 0;
for (const collection of backup.collections) {
  for (let offset = 0; offset < collection.documents.length; offset += 400) {
    const batch = db.batch();
    for (const record of collection.documents.slice(offset, offset + 400)) batch.set(db.doc(record.path), decode(record.data), { merge: true });
    await batch.commit();
    restored += collection.documents.slice(offset, offset + 400).length;
  }
}
console.log(`Merged ${restored} documents. Existing documents not present in the backup were not deleted.`);
