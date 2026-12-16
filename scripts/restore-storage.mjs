import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { decryptBackup } from "./lib/backup-crypto.mjs";
import { validateStorageBackupPayload } from "./lib/storage-backup.mjs";
import { resolveStorageBucket } from "./lib/applet-config.mjs";

const inputPath = process.argv.find((arg, index) => index > 1 && !arg.startsWith("--"));
if (!inputPath) throw new Error("Usage: npm run restore:storage -- backups/file.stpstorage [--confirm] [--overwrite]");
const confirm = process.env.CONFIRM_RESTORE === "YES" || process.argv.includes("--confirm");
const overwrite = process.argv.includes("--overwrite");
const key = process.env.STP_BACKUP_ENCRYPTION_KEY;
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const bucketName = resolveStorageBucket();
if (!key || !raw || !bucketName) throw new Error("STP_BACKUP_ENCRYPTION_KEY, FIREBASE_SERVICE_ACCOUNT_JSON and NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET are required.");
const service = JSON.parse(raw);
if (!service.project_id || !service.client_email || !service.private_key) throw new Error("Firebase service account JSON is invalid.");
const app = getApps()[0] || initializeApp({ credential: cert({ projectId: service.project_id, clientEmail: service.client_email, privateKey: service.private_key.replace(/\\n/g, "\n") }) });
const bucket = getStorage(app).bucket(bucketName);
const bytes = await fs.readFile(inputPath);
const digest = createHash("sha256").update(bytes).digest("hex");
const checksum = (await fs.readFile(`${inputPath}.sha256`, "utf8")).trim().split(/\s+/)[0]?.toLowerCase();
if (!/^[a-f0-9]{64}$/.test(checksum || "") || checksum !== digest) throw new Error("Storage backup SHA-256 checksum mismatch. Restore cancelled.");
const backup = decryptBackup(JSON.parse(bytes.toString("utf8")), key);
const summary = validateStorageBackupPayload(backup, { projectId: service.project_id, bucketName });
if (summary.objects !== Number(backup.objectCount)) throw new Error("Storage backup object count mismatch.");
console.log(`Storage backup validated: ${summary.objects} object(s), ${summary.totalBytes} bytes, created ${backup.createdAt}.`);
if (!confirm) {
  console.log("DRY RUN ONLY: no Storage objects were changed. Re-run with --confirm to restore; use --overwrite to replace existing objects.");
  process.exit(0);
}
let restored = 0;
let skipped = 0;
for (const item of backup.objects) {
  const file = bucket.file(item.name);
  if (!overwrite) {
    const [exists] = await file.exists();
    if (exists) { skipped += 1; continue; }
  }
  const metadata = {
    contentType: item.metadata?.contentType || "application/octet-stream",
    ...(item.metadata?.cacheControl ? { cacheControl: item.metadata.cacheControl } : {}),
    ...(item.metadata?.contentDisposition ? { contentDisposition: item.metadata.contentDisposition } : {}),
    ...(item.metadata?.contentEncoding ? { contentEncoding: item.metadata.contentEncoding } : {}),
    ...(item.metadata?.custom ? { metadata: item.metadata.custom } : {}),
  };
  await file.save(Buffer.from(item.data, "base64"), { resumable: false, metadata, validation: "crc32c" });
  restored += 1;
}
console.log(`Storage restore completed: ${restored} restored, ${skipped} existing object(s) skipped. Objects absent from backup were not deleted.`);
