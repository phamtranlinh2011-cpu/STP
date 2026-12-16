export const ENCRYPTED_BACKUP_FORMAT: string;
export function parseBackupKey(rawKey: string): Buffer;
export function encryptBackup(value: unknown, rawKey: string): Record<string, string>;
export function decryptBackup(envelope: unknown, rawKey: string): unknown;
