import fs from "node:fs/promises";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";

const inputPath = process.argv[2];
if (!inputPath) throw new Error("Usage: npm run restore:firestore -- backups/firestore-....json");
if (process.env.CONFIRM_RESTORE !== "YES") throw new Error("Set CONFIRM_RESTORE=YES to confirm a merge restore.");
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is required.");
const serviceAccount = JSON.parse(raw);
if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) throw new Error("Service account JSON is missing required fields.");
const app = getApps()[0] || initializeApp({ credential: cert({ projectId: serviceAccount.project_id, clientEmail: serviceAccount.client_email, privateKey: serviceAccount.private_key.replace(/\\n/g, "\n") }) });
const databaseId = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID;
const db = databaseId && databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app);
const backup = JSON.parse(await fs.readFile(inputPath, "utf8"));
if (backup.format !== "stp-firestore-backup-v1" || backup.projectId !== serviceAccount.project_id) throw new Error("Backup format or Firebase project ID does not match. Restore was cancelled.");
if (!Array.isArray(backup.collections)) throw new Error("Backup does not contain a collection list.");

function decode(value) {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === "object") {
    if (value.__stpType === "timestamp") return new Timestamp(value.seconds, value.nanoseconds);
    if (value.__stpType === "geopoint") return new GeoPoint(value.latitude, value.longitude);
    if (value.__stpType === "reference") return db.doc(value.path);
    if (value.__stpType === "bytes") return Buffer.from(value.base64, "base64");
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, decode(entry)]));
  }
  return value;
}

let restored = 0;
for (const collection of backup.collections) {
  if (!collection || typeof collection.path !== "string" || !Array.isArray(collection.documents)) throw new Error("Invalid backup collection entry.");
  for (let offset = 0; offset < collection.documents.length; offset += 400) {
    const batch = db.batch();
    for (const record of collection.documents.slice(offset, offset + 400)) {
      if (typeof record.path !== "string" || !record.data || typeof record.data !== "object") throw new Error("Invalid backup document entry.");
      batch.set(db.doc(record.path), decode(record.data), { merge: true });
      restored += 1;
    }
    await batch.commit();
  }
}
console.log(`Merged ${restored} documents from backup created at ${backup.createdAt}.`);
console.log("No existing document was deleted. Review restored data in Firebase Console before opening production traffic.");
