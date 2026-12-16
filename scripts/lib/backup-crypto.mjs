import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const ENCRYPTED_BACKUP_FORMAT = "stp-firestore-encrypted-backup-v2";

export function parseBackupKey(rawKey) {
  const value = String(rawKey || "").trim();
  let key;
  if (/^[a-f0-9]{64}$/i.test(value)) key = Buffer.from(value, "hex");
  else if (/^[A-Za-z0-9+/]{43}=$/.test(value)) key = Buffer.from(value, "base64");
  else throw new Error("STP_BACKUP_ENCRYPTION_KEY must be a 32-byte base64 value or 64-character hex string.");
  if (key.length !== 32) throw new Error("STP_BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

export function encryptBackup(value, rawKey) {
  const key = parseBackupKey(rawKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    algorithm: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

export function decryptBackup(envelope, rawKey) {
  const key = parseBackupKey(rawKey);
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)
    || envelope.format !== ENCRYPTED_BACKUP_FORMAT || envelope.algorithm !== "aes-256-gcm") {
    throw new Error("Unsupported or invalid encrypted backup format.");
  }
  const decodeBase64 = (value, expectedLength, label) => {
    if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error(`Invalid backup ${label}.`);
    const result = Buffer.from(value, "base64");
    if (result.toString("base64") !== value || (expectedLength && result.length !== expectedLength)) throw new Error(`Invalid backup ${label}.`);
    return result;
  };
  const iv = decodeBase64(envelope.iv, 12, "IV");
  const tag = decodeBase64(envelope.tag, 16, "authentication tag");
  const ciphertext = decodeBase64(envelope.ciphertext, null, "ciphertext");
  if (ciphertext.length > 1024 * 1024 * 1024) throw new Error("Encrypted backup exceeds the 1 GB safety limit.");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8"));
}
