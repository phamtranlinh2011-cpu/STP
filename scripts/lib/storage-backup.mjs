const MAX_STORAGE_BACKUP_BYTES = 100 * 1024 * 1024;
const MAX_STORAGE_OBJECTS = 10_000;

export function validateStorageObjectName(value) {
  if (typeof value !== "string" || !value || value.length > 1024 || value.startsWith("/") || value.includes("\\") || value.includes("\u0000")) return false;
  const segments = value.split("/");
  return segments.every(segment => segment && segment !== "." && segment !== "..");
}

export function validateStorageBackupPayload(payload, { projectId, bucketName } = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || payload.format !== "stp-storage-backup-v1") throw new Error("Unsupported Storage backup format.");
  if (projectId && payload.projectId !== projectId) throw new Error("Storage backup Firebase project ID does not match.");
  if (bucketName && payload.bucketName !== bucketName) throw new Error("Storage backup bucket does not match the configured target.");
  if (!Array.isArray(payload.objects) || payload.objects.length > MAX_STORAGE_OBJECTS) throw new Error("Storage backup object list is invalid or exceeds the limit.");
  let totalBytes = 0;
  const seen = new Set();
  for (const item of payload.objects) {
    if (!item || !validateStorageObjectName(item.name) || seen.has(item.name)) throw new Error("Storage backup contains an unsafe or duplicate object name.");
    seen.add(item.name);
    if (typeof item.data !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.data)) throw new Error(`Invalid base64 data for Storage object ${item.name}.`);
    const bytes = Buffer.from(item.data, "base64");
    if (bytes.toString("base64") !== item.data || bytes.length !== Number(item.size)) throw new Error(`Storage object size mismatch for ${item.name}.`);
    totalBytes += bytes.length;
    if (totalBytes > MAX_STORAGE_BACKUP_BYTES) throw new Error("Storage backup exceeds the 100 MB uncompressed safety limit.");
    if (item.metadata && (typeof item.metadata !== "object" || Array.isArray(item.metadata))) throw new Error(`Invalid metadata for Storage object ${item.name}.`);
  }
  if (totalBytes !== Number(payload.totalBytes)) throw new Error("Storage backup total byte count mismatch.");
  return { objects: payload.objects.length, totalBytes };
}

export const STORAGE_BACKUP_LIMITS = Object.freeze({ maxBytes: MAX_STORAGE_BACKUP_BYTES, maxObjects: MAX_STORAGE_OBJECTS });
