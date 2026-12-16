import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { encryptBackup, decryptBackup } from "./lib/backup-crypto.mjs";
import { STORAGE_BACKUP_LIMITS, validateStorageBackupPayload } from "./lib/storage-backup.mjs";
import { resolveStorageBucket } from "./lib/applet-config.mjs";

const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const key = process.env.STP_BACKUP_ENCRYPTION_KEY;
const bucketName = resolveStorageBucket();
if (!raw || !key || !bucketName) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON, STP_BACKUP_ENCRYPTION_KEY and NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET are required.");
const service = JSON.parse(raw);
if (!service.project_id || !service.client_email || !service.private_key) throw new Error("Firebase service account JSON is invalid.");
const app = getApps()[0] || initializeApp({ credential: cert({ projectId: service.project_id, clientEmail: service.client_email, privateKey: service.private_key.replace(/\\n/g, "\n") }) });
const bucket = getStorage(app).bucket(bucketName);
const objects = [];
let totalBytes = 0;
let pageToken;
do {
  const [files, , response] = await bucket.getFiles({ autoPaginate: false, maxResults: 100, ...(pageToken ? { pageToken } : {}) });
  for (const file of files) {
    const [metadata] = await file.getMetadata();
    const [contents] = await file.download();
    totalBytes += contents.length;
    if (objects.length + 1 > STORAGE_BACKUP_LIMITS.maxObjects || totalBytes > STORAGE_BACKUP_LIMITS.maxBytes) throw new Error("Storage backup exceeded its object-count or uncompressed-size safety limit. Use a bucket export tool for larger buckets.");
    const customMetadata = { ...(metadata.metadata || {}) };
    delete customMetadata.firebaseStorageDownloadTokens;
    objects.push({
      name: file.name,
      size: contents.length,
      data: contents.toString("base64"),
      metadata: {
        contentType: metadata.contentType || "application/octet-stream",
        ...(metadata.cacheControl ? { cacheControl: metadata.cacheControl } : {}),
        ...(metadata.contentDisposition ? { contentDisposition: metadata.contentDisposition } : {}),
        ...(metadata.contentEncoding ? { contentEncoding: metadata.contentEncoding } : {}),
        ...(Object.keys(customMetadata).length ? { custom: customMetadata } : {}),
      },
    });
  }
  pageToken = response?.nextPageToken;
} while (pageToken);

const backup = { format: "stp-storage-backup-v1", projectId: service.project_id, bucketName, createdAt: new Date().toISOString(), objectCount: objects.length, totalBytes, objects };
const envelope = encryptBackup(backup, key);
const verified = decryptBackup(envelope, key);
validateStorageBackupPayload(verified, { projectId: service.project_id, bucketName });
const output = Buffer.from(JSON.stringify(envelope), "utf8");
const digest = createHash("sha256").update(output).digest("hex");
const directory = path.resolve("backups");
await fs.mkdir(directory, { recursive: true, mode: 0o700 });
await fs.chmod(directory, 0o700);
const filename = `storage-${new Date().toISOString().replace(/[:.]/g, "-")}.stpstorage`;
const outputPath = path.join(directory, filename);
await fs.writeFile(outputPath, output, { mode: 0o600, flag: "wx" });
await fs.writeFile(`${outputPath}.sha256`, `${digest}  ${filename}\n`, { mode: 0o600, flag: "wx" });
console.log(`Encrypted Storage backup verified: ${objects.length} object(s), ${totalBytes} bytes, bucket ${bucketName}.`);
console.log(`Backup: ${outputPath}`);
console.log(`SHA-256: ${digest}`);
console.log("Firebase Storage download-token metadata was intentionally removed. Preserve this encrypted backup and its key separately.");
