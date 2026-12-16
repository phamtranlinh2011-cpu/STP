import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { DocumentReference, FieldPath, GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";
import { decryptBackup, encryptBackup } from "./lib/backup-crypto.mjs";
import { resolveDatabaseId } from "./lib/applet-config.mjs";

function loadConfig() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is required.");
  const serviceAccount = JSON.parse(raw);
  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) throw new Error("Service account JSON is missing required fields.");
  const app = getApps()[0] || initializeApp({ credential: cert({
    projectId: serviceAccount.project_id,
    clientEmail: serviceAccount.client_email,
    privateKey: serviceAccount.private_key.replace(/\\n/g, "\n"),
  }) });
  const databaseId = resolveDatabaseId();
  const db = databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app);
  return { projectId: serviceAccount.project_id, databaseId, db };
}

function encode(value) {
  if (value instanceof Timestamp) return { __stpType: "timestamp", seconds: value.seconds, nanoseconds: value.nanoseconds };
  if (value instanceof GeoPoint) return { __stpType: "geopoint", latitude: value.latitude, longitude: value.longitude };
  if (value instanceof DocumentReference) return { __stpType: "reference", path: value.path };
  if (Buffer.isBuffer(value)) return { __stpType: "bytes", base64: value.toString("base64") };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, encode(entry)]));
  return value;
}

const encryptionKey = process.env.STP_BACKUP_ENCRYPTION_KEY;
if (!encryptionKey) throw new Error("STP_BACKUP_ENCRYPTION_KEY is required. Generate a dedicated 32-byte key and store it separately from backups.");
const { db, projectId, databaseId } = loadConfig();
const collections = [];
let documents = 0;
async function exportCollection(collectionRef) {
  const entries = [];
  let cursor = null;
  while (true) {
    let pageQuery = collectionRef.orderBy(FieldPath.documentId()).limit(400);
    if (cursor) pageQuery = pageQuery.startAfter(cursor);
    const snapshot = await pageQuery.get();
    if (snapshot.empty) break;
    for (const document of snapshot.docs) {
      entries.push({ id: document.id, path: document.ref.path, data: encode(document.data()) });
      documents += 1;
      const nested = await document.ref.listCollections();
      for (const child of nested) await exportCollection(child);
    }
    cursor = snapshot.docs.at(-1);
    if (snapshot.size < 400) break;
  }
  collections.push({ path: collectionRef.path, documents: entries });
}

for (const collectionRef of await db.listCollections()) await exportCollection(collectionRef);
const backup = {
  format: "stp-firestore-backup-v2",
  projectId,
  databaseId,
  createdAt: new Date().toISOString(),
  documentCount: documents,
  collections,
};
const envelope = encryptBackup(backup, encryptionKey);
// Decrypt our own output before persisting to catch serialization/encryption failures early.
const verified = decryptBackup(envelope, encryptionKey);
if (verified.documentCount !== documents || verified.projectId !== projectId) throw new Error("Encrypted backup self-verification failed.");
const bytes = Buffer.from(JSON.stringify(envelope), "utf8");
const digest = createHash("sha256").update(bytes).digest("hex");
const outputDir = path.resolve("backups");
await fs.mkdir(outputDir, { recursive: true, mode: 0o700 });
await fs.chmod(outputDir, 0o700);
const fileName = `firestore-${new Date().toISOString().replace(/[:.]/g, "-")}.stpbackup`;
const outputPath = path.join(outputDir, fileName);
await fs.writeFile(outputPath, bytes, { mode: 0o600, flag: "wx" });
await fs.writeFile(`${outputPath}.sha256`, `${digest}  ${fileName}\n`, { mode: 0o600, flag: "wx" });
console.log(`Encrypted backup verified: ${documents} documents across ${collections.length} collection paths.`);
console.log(`Backup: ${outputPath}`);
console.log(`SHA-256: ${digest}`);
console.log("Keep the backup and encryption key in separate, access-controlled locations. Never commit either to source control.");
