import fs from "node:fs/promises";
import path from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { DocumentReference, GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";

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
  const databaseId = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID;
  return { app, projectId: serviceAccount.project_id, databaseId, db: databaseId && databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app) };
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

const { db, projectId, databaseId } = loadConfig();
const collections = [];
let documents = 0;
async function exportCollection(collectionRef) {
  const snapshot = await collectionRef.get();
  const entries = [];
  for (const document of snapshot.docs) {
    entries.push({ id: document.id, path: document.ref.path, data: encode(document.data()) });
    documents += 1;
    const nested = await document.ref.listCollections();
    for (const child of nested) await exportCollection(child);
  }
  collections.push({ path: collectionRef.path, documents: entries });
}

for (const collectionRef of await db.listCollections()) await exportCollection(collectionRef);
const outputDir = path.resolve("backups");
await fs.mkdir(outputDir, { recursive: true, mode: 0o700 });
const fileName = `firestore-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
const outputPath = path.join(outputDir, fileName);
const backup = { format: "stp-firestore-backup-v1", projectId, databaseId: databaseId || "(default)", createdAt: new Date().toISOString(), documentCount: documents, collections };
await fs.writeFile(outputPath, JSON.stringify(backup, null, 2), { mode: 0o600, flag: "wx" });
console.log(`Backed up ${documents} documents across ${collections.length} collection paths to ${outputPath}`);
console.log("WARNING: This file may contain private student information. Keep it encrypted and outside source control.");
