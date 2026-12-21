import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";

export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
export const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";
export const AI_CONFIG_COLLECTION = "serverSecrets";
export const AI_CONFIG_DOC_ID = "aiConfig";

export type GroqKeySource = "env" | "admin" | "memory" | "none";

type RuntimeMemoryGroqConfig = {
  apiKey: string;
  model: string;
  maskedKey: string;
  updatedAt: string;
  updatedByEmail: string;
};

const groqRuntimeHost = globalThis as typeof globalThis & {
  __stpRuntimeGroqConfig?: RuntimeMemoryGroqConfig | null;
};

export type GroqStoredConfigRecord = {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyScope: "hash_secret" | "service_account";
  maskedKey: string;
  model?: string;
  updatedAt?: unknown;
  updatedByUid?: string;
  updatedByEmail?: string;
};

export type GroqConfigStatus = {
  configured: boolean;
  source: GroqKeySource;
  persistent: boolean;
  maskedKey: string;
  model: string;
  defaultModel: string;
  envConfigured: boolean;
  adminConfigured: boolean;
  memoryConfigured: boolean;
  updatedAt: string | null;
  updatedByEmail: string | null;
};

export type ResolvedGroqRuntime = GroqConfigStatus & {
  apiKey: string | null;
};

export type GroqMessageTurn = {
  role: "user" | "model";
  text: string;
};

export class GroqApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GroqApiError";
    this.status = status;
  }
}

export function validateGroqApiKey(raw: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof raw !== "string") {
    return { ok: false, message: "Vui lòng nhập Groq API key." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: "Groq API key không được để trống." };
  }
  if (trimmed.length < 20 || trimmed.length > 256 || /\s/.test(trimmed)) {
    return { ok: false, message: "Định dạng Groq API key không hợp lệ." };
  }
  if (!trimmed.startsWith("gsk_")) {
    return { ok: false, message: "Groq API key phải bắt đầu bằng gsk_." };
  }
  return { ok: true, value: trimmed };
}

export function validateGroqModel(raw: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: "" };
  }
  if (typeof raw !== "string") {
    return { ok: false, message: "Tên mô hình Groq không hợp lệ." };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: "" };
  if (!/^[A-Za-z0-9._/:+-]{2,120}$/.test(trimmed)) {
    return { ok: false, message: "Tên mô hình Groq chứa ký tự không hợp lệ." };
  }
  return { ok: true, value: trimmed };
}

export function maskGroqApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length < 8) return "••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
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
    return {
      scope: "service_account",
      key: createHash("sha256").update(`stp-groq-sa:${servicePrivateKey}`).digest(),
    };
  }
  if (preferredScope === "hash_secret" && canUseHashSecret) {
    return {
      scope: "hash_secret",
      key: createHash("sha256").update(`stp-groq-hs:${hashSecret}`).digest(),
    };
  }
  if (canUseHashSecret) {
    return {
      scope: "hash_secret",
      key: createHash("sha256").update(`stp-groq-hs:${hashSecret}`).digest(),
    };
  }
  if (servicePrivateKey) {
    return {
      scope: "service_account",
      key: createHash("sha256").update(`stp-groq-sa:${servicePrivateKey}`).digest(),
    };
  }
  return null;
}

function encryptSecret(plaintext: string): {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyScope: "hash_secret" | "service_account";
} {
  const material = resolveEncryptionMaterial();
  if (!material) {
    throw new Error("Missing server secret material for encrypting API key.");
  }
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

function decryptSecret(record: Partial<GroqStoredConfigRecord>): string | null {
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
    const decipher = createDecipheriv(
      "aes-256-gcm",
      material.key,
      Buffer.from(record.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(record.authTag, "base64"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8").trim();
    return decrypted || null;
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

export async function getStoredGroqConfig(db: Firestore): Promise<{
  apiKey: string | null;
  model: string;
  maskedKey: string;
  updatedAt: string | null;
  updatedByEmail: string | null;
} | null> {
  const snap = await db.collection(AI_CONFIG_COLLECTION).doc(AI_CONFIG_DOC_ID).get();
  if (!snap.exists) return null;
  const data = (snap.data() || {}) as Partial<GroqStoredConfigRecord>;
  const apiKey = decryptSecret(data);
  const model = typeof data.model === "string" && validateGroqModel(data.model).ok ? data.model.trim() : "";
  const maskedKey = apiKey ? maskGroqApiKey(apiKey) : (typeof data.maskedKey === "string" ? data.maskedKey : "");
  return {
    apiKey,
    model,
    maskedKey,
    updatedAt: toIsoString(data.updatedAt),
    updatedByEmail: typeof data.updatedByEmail === "string" ? data.updatedByEmail : null,
  };
}

export async function resolveGroqConfig(db?: Firestore | null): Promise<ResolvedGroqRuntime> {
  const envKey = process.env.GROQ_API_KEY?.trim() || "";
  const envModel = process.env.GROQ_MODEL?.trim() || "";
  const stored = db ? await getStoredGroqConfig(db).catch(() => null) : null;
  const mem = groqRuntimeHost.__stpRuntimeGroqConfig ?? null;
  const adminConfigured = Boolean(stored?.apiKey);
  const memoryConfigured = Boolean(mem?.apiKey);
  const envConfigured = Boolean(envKey);

  if (envConfigured) {
    return {
      configured: true,
      source: "env",
      persistent: true,
      apiKey: envKey,
      maskedKey: maskGroqApiKey(envKey),
      model: envModel || stored?.model || mem?.model || DEFAULT_GROQ_MODEL,
      defaultModel: DEFAULT_GROQ_MODEL,
      envConfigured: true,
      adminConfigured,
      memoryConfigured,
      updatedAt: stored?.updatedAt ?? mem?.updatedAt ?? null,
      updatedByEmail: stored?.updatedByEmail ?? mem?.updatedByEmail ?? null,
    };
  }

  if (adminConfigured && stored?.apiKey) {
    return {
      configured: true,
      source: "admin",
      persistent: true,
      apiKey: stored.apiKey,
      maskedKey: stored.maskedKey || maskGroqApiKey(stored.apiKey),
      model: envModel || stored.model || DEFAULT_GROQ_MODEL,
      defaultModel: DEFAULT_GROQ_MODEL,
      envConfigured: false,
      adminConfigured: true,
      memoryConfigured,
      updatedAt: stored.updatedAt,
      updatedByEmail: stored.updatedByEmail,
    };
  }

  if (memoryConfigured && mem?.apiKey) {
    return {
      configured: true,
      source: "memory",
      persistent: false,
      apiKey: mem.apiKey,
      maskedKey: mem.maskedKey || maskGroqApiKey(mem.apiKey),
      model: envModel || mem.model || DEFAULT_GROQ_MODEL,
      defaultModel: DEFAULT_GROQ_MODEL,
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
    apiKey: null,
    maskedKey: "",
    model: envModel || DEFAULT_GROQ_MODEL,
    defaultModel: DEFAULT_GROQ_MODEL,
    envConfigured: false,
    adminConfigured: false,
    memoryConfigured: false,
    updatedAt: stored?.updatedAt ?? null,
    updatedByEmail: stored?.updatedByEmail ?? null,
  };
}

function toPublicStatus(resolved: ResolvedGroqRuntime): GroqConfigStatus {
  return {
    configured: resolved.configured,
    source: resolved.source,
    persistent: resolved.persistent,
    maskedKey: resolved.maskedKey,
    model: resolved.model,
    defaultModel: resolved.defaultModel,
    envConfigured: resolved.envConfigured,
    adminConfigured: resolved.adminConfigured,
    memoryConfigured: resolved.memoryConfigured,
    updatedAt: resolved.updatedAt,
    updatedByEmail: resolved.updatedByEmail,
  };
}

export async function saveRuntimeGroqConfig(input: {
  apiKey?: string;
  model?: string;
  actorEmail: string;
}): Promise<GroqConfigStatus> {
  const existing = groqRuntimeHost.__stpRuntimeGroqConfig ?? null;
  const nextApiKey = typeof input.apiKey === "string" && input.apiKey.trim()
    ? input.apiKey.trim()
    : existing?.apiKey || "";
  if (!nextApiKey) {
    throw new Error("Vui lòng nhập Groq API key.");
  }
  const nextModel = typeof input.model === "string" ? input.model.trim() : "";
  groqRuntimeHost.__stpRuntimeGroqConfig = {
    apiKey: nextApiKey,
    model: nextModel,
    maskedKey: maskGroqApiKey(nextApiKey),
    updatedAt: new Date().toISOString(),
    updatedByEmail: input.actorEmail,
  };
  return toPublicStatus(await resolveGroqConfig(null));
}

export async function clearRuntimeGroqConfig(): Promise<GroqConfigStatus> {
  groqRuntimeHost.__stpRuntimeGroqConfig = null;
  return toPublicStatus(await resolveGroqConfig(null));
}

export async function saveStoredGroqConfig(
  db: Firestore,
  input: {
    apiKey?: string;
    model?: string;
    actorUid: string;
    actorEmail: string;
  },
): Promise<GroqConfigStatus> {
  const docRef = db.collection(AI_CONFIG_COLLECTION).doc(AI_CONFIG_DOC_ID);
  const existing = await docRef.get();
  const existingData = (existing.exists ? existing.data() : {}) as Partial<GroqStoredConfigRecord>;

  let finalApiKey: string | null = null;
  let encryptedPatch: Partial<GroqStoredConfigRecord> = {};

  if (typeof input.apiKey === "string" && input.apiKey.trim()) {
    const encrypted = encryptSecret(input.apiKey.trim());
    finalApiKey = input.apiKey.trim();
    encryptedPatch = {
      ...encrypted,
      maskedKey: maskGroqApiKey(finalApiKey),
    };
  } else {
    finalApiKey = decryptSecret(existingData);
    if (!finalApiKey) {
      throw new Error("Vui lòng nhập Groq API key.");
    }
  }

  const nextModel = typeof input.model === "string" ? input.model.trim() : "";

  await docRef.set(
    {
      ...encryptedPatch,
      model: nextModel,
      updatedAt: FieldValue.serverTimestamp(),
      updatedByUid: input.actorUid,
      updatedByEmail: input.actorEmail,
    },
    { merge: true },
  );

  return toPublicStatus(await resolveGroqConfig(db));
}

export async function clearStoredGroqConfig(db: Firestore): Promise<GroqConfigStatus> {
  await db.collection(AI_CONFIG_COLLECTION).doc(AI_CONFIG_DOC_ID).delete();
  return toPublicStatus(await resolveGroqConfig(db));
}

export async function callGroqChat(input: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  history: GroqMessageTurn[];
  message: string;
}): Promise<{ reply: string; model: string }> {
  const messages = [
    { role: "system" as const, content: input.systemInstruction },
    ...input.history.map((turn) => ({
      role: turn.role === "model" ? ("assistant" as const) : ("user" as const),
      content: turn.text,
    })),
    { role: "user" as const, content: input.message },
  ];

  const response = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: input.model || DEFAULT_GROQ_MODEL,
      messages,
      temperature: 0.6,
      max_tokens: 1600,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    model?: string;
    choices?: Array<{ message?: { content?: unknown } }>;
    error?: { message?: unknown; code?: unknown };
  };

  if (!response.ok) {
    const errMsg = typeof payload.error?.message === "string" ? payload.error.message : `HTTP ${response.status}`;
    throw new GroqApiError(response.status, errMsg);
  }

  const content = payload.choices?.[0]?.message?.content;
  const reply = typeof content === "string" ? content.trim() : "";
  return {
    reply,
    model: typeof payload.model === "string" ? payload.model : input.model || DEFAULT_GROQ_MODEL,
  };
}
