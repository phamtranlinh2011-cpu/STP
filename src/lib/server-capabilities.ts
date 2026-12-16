export type Capabilities = {
  firebaseAdmin: boolean;
  serverAuthReady: boolean;
  gemini: boolean;
  turnstile: boolean;
  turnstileRequired: boolean;
  turnstileSiteKey: string;
};

export type ServerHealth = {
  status: "ok" | "degraded";
  timestamp: string;
  liveness: {
    status: "ok";
  };
  readiness: {
    status: "ok" | "degraded";
    ready: boolean;
    mode: "full" | "partial" | "client-fallback" | "unavailable";
    degradedReasons: string[];
    firestoreOk: boolean;
    firestoreMode: string;
    firestoreLatencyMs: number | null;
  };
  configuration: Capabilities;
};

let cached: { fetchedAt: number; value: ServerHealth } | null = null;
let inFlight: Promise<ServerHealth> | null = null;
const TTL_MS = 60_000;

const FALLBACK_CAPABILITIES: Capabilities = {
  firebaseAdmin: false,
  serverAuthReady: false,
  gemini: false,
  turnstile: false,
  turnstileRequired: false,
  turnstileSiteKey: "",
};

function normalizeHealthPayload(data: unknown): ServerHealth | null {
  if (!data || typeof data !== "object") return null;
  const record = data as {
    status?: unknown;
    timestamp?: unknown;
    liveness?: { status?: unknown };
    readiness?: {
      status?: unknown;
      ready?: unknown;
      mode?: unknown;
      degradedReasons?: unknown;
      checks?: {
        firestore?: { ok?: unknown; mode?: unknown; latencyMs?: unknown };
      };
    };
    configuration?: {
      firebaseAdmin?: unknown;
      serverAuthReady?: unknown;
      gemini?: unknown;
      turnstile?: unknown;
      turnstileRequired?: unknown;
      turnstileSiteKey?: unknown;
    };
  };
  if (!record.configuration || typeof record.configuration !== "object") return null;

  const configuration: Capabilities = {
    firebaseAdmin: Boolean(record.configuration.firebaseAdmin),
    serverAuthReady: Boolean(record.configuration.serverAuthReady),
    gemini: Boolean(record.configuration.gemini),
    turnstile: Boolean(record.configuration.turnstile),
    turnstileRequired: Boolean(record.configuration.turnstileRequired),
    turnstileSiteKey: typeof record.configuration.turnstileSiteKey === "string"
      ? record.configuration.turnstileSiteKey.trim()
      : "",
  };

  const firestoreCheck = record.readiness?.checks?.firestore;
  const status = record.status === "ok" ? "ok" : "degraded";
  const readinessStatus = record.readiness?.status === "ok" ? "ok" : "degraded";
  const rawMode = record.readiness?.mode;
  const mode = rawMode === "full" || rawMode === "partial" || rawMode === "client-fallback" || rawMode === "unavailable"
    ? rawMode
    : (configuration.firebaseAdmin ? "partial" : "client-fallback");

  return {
    status,
    timestamp: typeof record.timestamp === "string" ? record.timestamp : new Date().toISOString(),
    liveness: { status: "ok" },
    readiness: {
      status: readinessStatus,
      ready: typeof record.readiness?.ready === "boolean" ? record.readiness.ready : status === "ok",
      mode,
      degradedReasons: Array.isArray(record.readiness?.degradedReasons)
        ? record.readiness.degradedReasons.filter((item): item is string => typeof item === "string")
        : [],
      firestoreOk: Boolean(firestoreCheck?.ok),
      firestoreMode: typeof firestoreCheck?.mode === "string" ? firestoreCheck.mode : "none",
      firestoreLatencyMs: typeof firestoreCheck?.latencyMs === "number" ? firestoreCheck.latencyMs : null,
    },
    configuration,
  };
}

export async function getServerHealth(options?: { fresh?: boolean }): Promise<ServerHealth> {
  const fresh = Boolean(options?.fresh);
  if (!fresh && cached && Date.now() - cached.fetchedAt < TTL_MS) {
    return cached.value;
  }
  if (!fresh && inFlight) return inFlight;

  const run = (async () => {
    try {
      const response = await fetch(fresh ? "/api/health?fresh=1" : "/api/health", {
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      });
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error("Health check returned non-JSON payload");
      }
      const parsed = normalizeHealthPayload(await response.json());
      if (!parsed) throw new Error("Health check payload invalid");
      cached = { fetchedAt: Date.now(), value: parsed };
      return parsed;
    } catch {
      return {
        status: "degraded",
        timestamp: new Date().toISOString(),
        liveness: { status: "ok" },
        readiness: {
          status: "degraded",
          ready: false,
          mode: "unavailable",
          degradedReasons: ["health_endpoint_unreachable"],
          firestoreOk: false,
          firestoreMode: "none",
          firestoreLatencyMs: null,
        },
        configuration: FALLBACK_CAPABILITIES,
      } satisfies ServerHealth;
    } finally {
      if (!fresh) inFlight = null;
    }
  })();

  if (!fresh) inFlight = run;
  return run;
}

export async function getServerCapabilities(): Promise<Capabilities> {
  const health = await getServerHealth();
  return health.configuration;
}

export async function isFirebaseAdminAvailable(): Promise<boolean> {
  const caps = await getServerCapabilities();
  return caps.firebaseAdmin;
}
