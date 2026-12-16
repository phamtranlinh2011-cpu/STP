import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { decryptBackup } from "./lib/backup-crypto.mjs";

const inputPath = process.argv.find((arg, index) => index > 1 && !arg.startsWith("--"));
if (!inputPath) throw new Error("Usage: npm run verify:backup -- backups/file.stpbackup");
const key = process.env.STP_BACKUP_ENCRYPTION_KEY;
if (!key) throw new Error("STP_BACKUP_ENCRYPTION_KEY is required.");
const bytes = await fs.readFile(inputPath);
const digest = createHash("sha256").update(bytes).digest("hex");
const checksum = await fs.readFile(`${inputPath}.sha256`, "utf8");
const expected = checksum.trim().split(/\s+/)[0]?.toLowerCase();
if (!/^[a-f0-9]{64}$/.test(expected || "") || expected !== digest) throw new Error("Backup SHA-256 checksum mismatch.");
const backup = decryptBackup(JSON.parse(bytes.toString("utf8")), key);
if (backup?.format !== "stp-firestore-backup-v2" || !Array.isArray(backup.collections)) throw new Error("Backup payload is invalid.");
const documentCount = backup.collections.reduce((total, item) => total + (Array.isArray(item.documents) ? item.documents.length : 0), 0);
if (documentCount !== Number(backup.documentCount)) throw new Error("Backup document count mismatch.");
console.log(`Verified encrypted backup: ${backup.projectId}/${backup.databaseId}, ${documentCount} document(s), ${backup.createdAt}, SHA-256 ${digest}`);
