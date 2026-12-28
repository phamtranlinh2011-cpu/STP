import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { isExtractedRealIp } from "./rate-limit-core.mjs";
import {
  getAllowedTurnstileHostnames,
  isTurnstileRequiredOnRegisterCore,
  normalizeTurnstileHostname,
  validateTurnstileVerifyResult,
} from "./turnstile-core.mjs";

const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_CONFIG_COLLECTION = "serverSecrets";
export const TURNSTILE_CONFIG_DOC_ID = "turnstileConfig";

export type TurnstileKeySource = "env" | "admin" | "memory" | "none";

type RuntimeMemoryTurnstileConfig = {
  siteKey: string;
  secretKey: string;
  maskedSecret: string;
  allowedHostnames: string[];
  enabled: boolean;
  updatedAt: string;
  updatedByEmail: string;
};

type StoredTurnstileRecord = {
  siteKey: string;
  ciphertext: string;
  iv: string;
  authTag: string;
  keyScope: "hash_secret" | "service_account";
  maskedSecret: string;
  allowedHostnames?: string[];
  enabled?: boolean;
  updatedAt?: unknown;
  updatedByUid?: string;
  updatedByEmail?: string;
};

export type TurnstileConfigStatus = {
  configured: boolean;
  source: TurnstileKeySource;
  persistent: boolean;
  enabled: boolean;
  siteKey: string;
  maskedSecret: string;
  allowedHostnames: string[];
  envConfigured: boolean;
  adminConfigured: boolean;
  memoryConfigured: boolean;
  updatedAt: string | null;
  updatedByEmail: string | null;
};

export type ResolvedTurnstileRuntime = TurnstileConfigStatus & {
  secretKey: string | null;
};

const turnstileRuntimeHost = globalThis as typeof globalThis & {
  __stpRuntimeTurnstileConfig?: RuntimeMemoryTurnstileConfig | null;
};

function maskSecretValue(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length < 8) return "••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function validateTurnstileSiteKey(raw: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof raw !== "string") return { ok: false, message: "Vui lòng nhập Site Key Cloudflare Turnstile." };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, message: "Site Key không được để trống." };
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(trimmed)) {
    return { ok: false, message: "Định dạng Site Key Turnstile không hợp lệ." };
  }
  return { ok: true, value: trimmed };
}

export function validateTurnstileSecretKey(raw: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof raw !== "string") return { ok: false, message: "Vui lòng nhập Secret Key Cloudflare Turnstile." };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, message: "Secret Key không được để trống." };
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(trimmed)) {
    return { ok: false, message: "Định dạng Secret Key Turnstile không hợp lệ." };
  }
  return { ok: true, value: trimmed };
}

export function parseAllowedHostnamesInput(raw: unknown): string[] {
  if (typeof raw !== "string" && !Array.isArray(raw)) return [];
  const items = Array.isArray(raw) ? raw : raw.split(/[\n,;]+/);
  const result = new Set<string>();
  for (const item of items) {
    const normalized = normalizeTurnstileHostname(item);
    if (normalized) result.add(normalized);
    if (result.size >= 20) break;
  }
  return Array.from(result);
}

function resolveEncryptionMaterial(preferredScope?: "hash_secret" | "service_account"): {
  key: Buffer;
  scope: "hash_secret" | "service_account";
} | null {
  const hashSecret = process.env.IDENTIFIER_HASH_SECRET?.trim() || "";
  const canUseHashSecret = hashSecret.length >= 32;

  let servicePrivateKey = "";
  const rawService = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || "";
  if (rawService) {
    try {
      const parsed = JSON.parse(rawService) as { private_key?: unknown };
      if (typeof parsed.private_key === "string" && parsed.private_key.trim().length >= 32) {
        servicePrivateKey = parsed.private_key.replace(/\\n/g, "\n");
      }
    } catch {
      servicePrivateKey = "";
    }
  }

  if (preferredScope === "service_account" && servicePrivateKey) {
    return { scope: "service_account", key: createHash("sha256").update(`stp-ts-sa:${servicePrivateKey}`).digest() };
  }
  if (preferredScope === "hash_secret" && canUseHashSecret) {
    return { scope: "hash_secret", key: createHash("sha256").update(`stp-ts-hs:${hashSecret}`).digest() };
  }
  if (canUseHashSecret) {
    return { scope: "hash_secret", key: createHash("sha256").update(`stp-ts-hs:${hashSecret}`).digest() };
  }
  if (servicePrivateKey) {
    return { scope: "service_account", key: createHash("sha256").update(`stp-ts-sa:${servicePrivateKey}`).digest() };
  }
  return null;
}

function encryptSecret(plaintext: string) {
  const material = resolveEncryptionMaterial();
  if (!material) throw new Error("Missing server secret material for encrypting Turnstile secret.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", material.key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyScope: material.scope,
  };
}

function decryptSecret(record: Partial<StoredTurnstileRecord>): string | null {
  if (
    typeof record.ciphertext !== "string"
    || typeof record.iv !== "string"
    || typeof record.authTag !== "string"
  ) {
    return null;
  }
  const preferred = record.keyScope === "hash_secret" || record.keyScope === "service_account"
    ? record.keyScope
    : undefined;
  const material = resolveEncryptionMaterial(preferred);
  if (!material) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", material.key, Buffer.from(record.iv, "base64"));
    decipher.setAuthTag(Buffer.from(record.authTag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8").trim() || null;
  } catch {
    return null;
  }
}

function toIsoString(raw: unknown): string | null {
  if (!raw) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw.toISOString();
  if (typeof raw === "string") {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  if (typeof raw === "object" && "toDate" in raw && typeof (raw as { toDate?: unknown }).toDate === "function") {
    try {
      const parsed = (raw as { toDate: () => Date }).toDate();
      return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function toPublicStatus(resolved: ResolvedTurnstileRuntime): TurnstileConfigStatus {
  return {
    configured: resolved.configured,
    source: resolved.source,
    persistent: resolved.persistent,
    enabled: resolved.enabled,
    siteKey: resolved.siteKey,
    maskedSecret: resolved.maskedSecret,
    allowedHostnames: resolved.allowedHostnames,
    envConfigured: resolved.envConfigured,
    adminConfigured: resolved.adminConfigured,
    memoryConfigured: resolved.memoryConfigured,
    updatedAt: resolved.updatedAt,
    updatedByEmail: resolved.updatedByEmail,
  };
}

export function getTurnstileSiteKey(): string {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";
}

export function getTurnstileSecretKey(): string {
  return process.env.TURNSTILE_SECRET_KEY?.trim() || "";
}

export function isTurnstileConfigured(): boolean {
  return Boolean(getTurnstileSiteKey() && getTurnstileSecretKey());
}

export function isTurnstileRequiredOnRegister(): boolean {
  return isTurnstileRequiredOnRegisterCore(process.env);
}

async function getStoredTurnstileConfig(db: Firestore): Promise<{
  siteKey: string;
  secretKey: string | null;
  maskedSecret: string;
  allowedHostnames: string[];
  enabled: boolean;
  updatedAt: string | null;
  updatedByEmail: string | null;
} | null> {
  const snap = await db.collection(TURNSTILE_CONFIG_COLLECTION).doc(TURNSTILE_CONFIG_DOC_ID).get();
  if (!snap.exists) return null;
  const data = (snap.data() || {}) as Partial<StoredTurnstileRecord>;
  const secretKey = decryptSecret(data);
  const siteKey = typeof data.siteKey === "string" ? data.siteKey.trim() : "";
  return {
    siteKey,
    secretKey,
    maskedSecret: secretKey ? maskSecretValue(secretKey) : (typeof data.maskedSecret === "string" ? data.maskedSecret : ""),
    allowedHostnames: parseAllowedHostnamesInput(data.allowedHostnames),
    enabled: Boolean(data.enabled),
    updatedAt: toIsoString(data.updatedAt),
    updatedByEmail: typeof data.updatedByEmail === "string" ? data.updatedByEmail : null,
  };
}

export class TurnstileConfigReadError extends Error {
  constructor(cause?: unknown) {
    super("TURNSTILE_CONFIG_READ_FAILED");
    this.name = "TurnstileConfigReadError";
    if (cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = cause;
    }
  }
}

export async function resolveTurnstileConfig(db?: Firestore | null): Promise<ResolvedTurnstileRuntime> {
  const envSiteKey = getTurnstileSiteKey();
  const envSecretKey = getTurnstileSecretKey();
  const envConfigured = Boolean(envSiteKey && envSecretKey);
  const envRequired = isTurnstileRequiredOnRegisterCore(process.env);
  const envAllowedHostnames = parseAllowedHostnamesInput(process.env.TURNSTILE_ALLOWED_HOSTNAMES || "");

  let stored: Awaited<ReturnType<typeof getStoredTurnstileConfig>> = null;
  if (db) {
    try {
      stored = await getStoredTurnstileConfig(db);
    } catch (error) {
      if (!envConfigured && !envRequired) {
        throw new TurnstileConfigReadError(error);
      }
      stored = null;
    }
  }
  const mem = turnstileRuntimeHost.__stpRuntimeTurnstileConfig ?? null;
  const adminConfigured = Boolean(stored?.siteKey && stored?.secretKey);
  const memoryConfigured = Boolean(mem?.siteKey && mem?.secretKey);

  if (envConfigured || envRequired) {
    return {
      configured: envConfigured,
      source: envConfigured ? "env" : "none",
      persistent: envConfigured,
      enabled: envRequired,
      siteKey: envSiteKey,
      secretKey: envSecretKey || null,
      maskedSecret: envSecretKey ? maskSecretValue(envSecretKey) : "",
      allowedHostnames: envAllowedHostnames,
      envConfigured,
      adminConfigured,
      memoryConfigured,
      updatedAt: stored?.updatedAt ?? mem?.updatedAt ?? null,
      updatedByEmail: stored?.updatedByEmail ?? mem?.updatedByEmail ?? null,
    };
  }

  if (adminConfigured && stored?.secretKey) {
    return {
      configured: true,
      source: "admin",
      persistent: true,
      enabled: stored.enabled,
      siteKey: stored.siteKey,
      secretKey: stored.secretKey,
      maskedSecret: stored.maskedSecret || maskSecretValue(stored.secretKey),
      allowedHostnames: stored.allowedHostnames,
      envConfigured: false,
      adminConfigured: true,
      memoryConfigured,
      updatedAt: stored.updatedAt,
      updatedByEmail: stored.updatedByEmail,
    };
  }

  if (memoryConfigured && mem?.secretKey) {
    return {
      configured: true,
      source: "memory",
      persistent: false,
      enabled: mem.enabled,
      siteKey: mem.siteKey,
      secretKey: mem.secretKey,
      maskedSecret: mem.maskedSecret || maskSecretValue(mem.secretKey),
      allowedHostnames: mem.allowedHostnames,
      envConfigured: false,
      adminConfigured: false,
      memoryConfigured: true,
      updatedAt: mem.updatedAt,
      updatedByEmail: mem.updatedByEmail,
    };
  }

  return {
    configured: false,
    source: "none",
    persistent: false,
    enabled: false,
    siteKey: "",
    secretKey: null,
    maskedSecret: "",
    allowedHostnames: [],
    envConfigured: false,
    adminConfigured: false,
    memoryConfigured: false,
    updatedAt: stored?.updatedAt ?? null,
    updatedByEmail: stored?.updatedByEmail ?? null,
  };
}

export async function saveRuntimeTurnstileConfig(input: {
  siteKey: string;
  secretKey?: string;
  allowedHostnames: string[];
  enabled: boolean;
  actorEmail: string;
}): Promise<TurnstileConfigStatus> {
  const existing = turnstileRuntimeHost.__stpRuntimeTurnstileConfig ?? null;
  const nextSecret = input.secretKey?.trim() || existing?.secretKey || "";
  if (!nextSecret) {
    throw new Error("Vui lòng nhập Secret Key Cloudflare Turnstile.");
  }
  turnstileRuntimeHost.__stpRuntimeTurnstileConfig = {
    siteKey: input.siteKey.trim(),
    secretKey: nextSecret,
    maskedSecret: maskSecretValue(nextSecret),
    allowedHostnames: input.allowedHostnames,
    enabled: input.enabled,
    updatedAt: new Date().toISOString(),
    updatedByEmail: input.actorEmail,
  };
  return toPublicStatus(await resolveTurnstileConfig(null));
}

export async function clearRuntimeTurnstileConfig(): Promise<TurnstileConfigStatus> {
  turnstileRuntimeHost.__stpRuntimeTurnstileConfig = null;
  return toPublicStatus(await resolveTurnstileConfig(null));
}

export async function saveStoredTurnstileConfig(
  db: Firestore,
  input: {
    siteKey: string;
    secretKey?: string;
    allowedHostnames: string[];
    enabled: boolean;
    actorUid: string;
    actorEmail: string;
  },
): Promise<TurnstileConfigStatus> {
  const docRef = db.collection(TURNSTILE_CONFIG_COLLECTION).doc(TURNSTILE_CONFIG_DOC_ID);
  const existing = await docRef.get();
  const existingData = (existing.exists ? existing.data() : {}) as Partial<StoredTurnstileRecord>;

  let secretPatch: Partial<StoredTurnstileRecord> = {};
  if (input.secretKey?.trim()) {
    const trimmed = input.secretKey.trim();
    secretPatch = {
      ...encryptSecret(trimmed),
      maskedSecret: maskSecretValue(trimmed),
    };
  } else {
    const decrypted = decryptSecret(existingData);
    if (!decrypted) {
      throw new Error("Vui lòng nhập Secret Key Cloudflare Turnstile.");
    }
  }

  await docRef.set(
    {
      ...secretPatch,
      siteKey: input.siteKey.trim(),
      allowedHostnames: input.allowedHostnames,
      enabled: input.enabled,
      updatedAt: FieldValue.serverTimestamp(),
      updatedByUid: input.actorUid,
      updatedByEmail: input.actorEmail,
    },
    { merge: true },
  );

  return toPublicStatus(await resolveTurnstileConfig(db));
}

export async function clearStoredTurnstileConfig(db: Firestore): Promise<TurnstileConfigStatus> {
  await db.collection(TURNSTILE_CONFIG_COLLECTION).doc(TURNSTILE_CONFIG_DOC_ID).delete();
  return toPublicStatus(await resolveTurnstileConfig(db));
}

export type TurnstileServerVerification =
  | { ok: true; hostname: string }
  | { ok: false; status: number; reason: string; message: string };

export async function verifyTurnstileToken(params: {
  token: unknown;
  remoteIp?: string;
  expectedAction?: string;
  secretKey?: string | null;
  allowedHostnames?: string[];
}): Promise<TurnstileServerVerification> {
  const secret = (params.secretKey ?? getTurnstileSecretKey()).trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      reason: "not_configured",
      message: "Hệ thống xác minh chống bot chưa được cấu hình trên máy chủ.",
    };
  }

  const token = typeof params.token === "string" ? params.token.trim() : "";
  if (!token || token.length > 2048 || /\s/.test(token)) {
    return {
      ok: false,
      status: 400,
      reason: "missing_token",
      message: "Vui lòng hoàn tất xác minh Cloudflare Turnstile.",
    };
  }

  const form = new URLSearchParams();
  form.set("secret", secret);
  form.set("response", token);
  if (params.remoteIp && isExtractedRealIp(params.remoteIp)) {
    form.set("remoteip", params.remoteIp);
  }

  let verifyPayload: Record<string, unknown> | null = null;
  try {
    const response = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: 502,
        reason: "siteverify_http_error",
        message: "Không thể xác minh Cloudflare Turnstile lúc này. Vui lòng thử lại.",
      };
    }
    verifyPayload = (await response.json()) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      status: 502,
      reason: "siteverify_unavailable",
      message: "Không thể kết nối dịch vụ xác minh Cloudflare Turnstile. Vui lòng thử lại.",
    };
  }

  const envWithExtraHosts = params.allowedHostnames?.length
    ? {
        ...process.env,
        TURNSTILE_ALLOWED_HOSTNAMES: [
          process.env.TURNSTILE_ALLOWED_HOSTNAMES || "",
          ...params.allowedHostnames,
        ]
          .filter(Boolean)
          .join(","),
      }
    : process.env;
  const allowedHostnames = getAllowedTurnstileHostnames(envWithExtraHosts);
  const outcome = validateTurnstileVerifyResult(verifyPayload, {
    allowedHostnames,
    expectedAction: params.expectedAction || "register",
    env: envWithExtraHosts,
  });

  if (!outcome.ok) {
    return {
      ok: false,
      status: 403,
      reason: outcome.reason,
      message:
        outcome.reason === "hostname_mismatch"
          ? "Token xác minh Turnstile không hợp lệ cho tên miền hiện tại."
          : "Xác minh Cloudflare Turnstile thất bại hoặc đã hết hạn. Vui lòng thử lại.",
    };
  }

  return { ok: true, hostname: outcome.hostname };
}
