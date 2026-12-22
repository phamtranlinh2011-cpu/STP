import appletConfig from "../../firebase-applet-config.json";
import { adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  evaluateReadinessReport,
  type FirestoreProbeResult,
  type ReadinessReport,
} from "@/lib/health-core.mjs";
import { resolveGroqConfig } from "@/lib/groq/server";
import { resolveTurnstileConfig } from "@/lib/security/turnstile";

const PROBE_TIMEOUT_MS = 2500;
const PROBE_CACHE_TTL_MS = 5000;

const healthGlobal = globalThis as typeof globalThis & {
  __stpHealthProbeCache?: { expiresAt: number; probe: FirestoreProbeResult };
  __stpHealthProbeInFlight?: Promise<FirestoreProbeResult>;
};

function getFirebaseClientRuntimeConfig() {
  const projectId = (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || appletConfig.projectId || "").trim();
  const apiKey = (process.env.NEXT_PUBLIC_FIREBASE_API_KEY || appletConfig.apiKey || "").trim();
  const databaseId = (process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || appletConfig.firestoreDatabaseId || "(default)").trim();
  const valid = Boolean(
    projectId
      && projectId !== "remixed-project-id"
      && apiKey
      && !apiKey.startsWith("your-")
      && databaseId,
  );
  return { projectId, apiKey, databaseId, valid };
}

async function runFirestoreProbe(): Promise<FirestoreProbeResult> {
  const config = getFirebaseClientRuntimeConfig();
  const startedAt = Date.now();

  if (hasAdminCredentials) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        adminDb().collection("donationTransparency").doc("summary").get(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("firestore_admin_timeout")), PROBE_TIMEOUT_MS);
        }),
      ]);
      return {
        ok: true,
        mode: "admin",
        latencyMs: Date.now() - startedAt,
      };
    } catch (error) {
      const detail = error instanceof Error && error.message === "firestore_admin_timeout"
        ? "firestore_admin_timeout"
        : "firestore_admin_unreachable";
      return {
        ok: false,
        mode: "admin",
        latencyMs: Date.now() - startedAt,
        detail,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  if (!config.valid) {
    return {
      ok: false,
      mode: "none",
      latencyMs: null,
      detail: "firebase_config_missing",
    };
  }

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/databases/${encodeURIComponent(config.databaseId)}/documents/donationTransparency/summary?key=${encodeURIComponent(config.apiKey)}`;
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - startedAt;
    if (response.status === 200 || response.status === 404) {
      return {
        ok: true,
        mode: "client-rest",
        latencyMs,
      };
    }
    return {
      ok: false,
      mode: "client-rest",
      latencyMs,
      detail: `firestore_http_${response.status}`,
    };
  } catch (error) {
    const isTimeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      ok: false,
      mode: "client-rest",
      latencyMs: Date.now() - startedAt,
      detail: isTimeout ? "firestore_rest_timeout" : "firestore_rest_unreachable",
    };
  }
}

async function getFirestoreProbe(fresh = false): Promise<FirestoreProbeResult> {
  const now = Date.now();
  if (!fresh && healthGlobal.__stpHealthProbeCache && healthGlobal.__stpHealthProbeCache.expiresAt > now) {
    return healthGlobal.__stpHealthProbeCache.probe;
  }
  if (!fresh && healthGlobal.__stpHealthProbeInFlight) {
    return healthGlobal.__stpHealthProbeInFlight;
  }

  const run = runFirestoreProbe()
    .then((probe) => {
      healthGlobal.__stpHealthProbeCache = {
        expiresAt: Date.now() + PROBE_CACHE_TTL_MS,
        probe,
      };
      return probe;
    })
    .finally(() => {
      healthGlobal.__stpHealthProbeInFlight = undefined;
    });

  if (!fresh) {
    healthGlobal.__stpHealthProbeInFlight = run;
  }
  return run;
}

export async function collectReadinessReport(options?: {
  fresh?: boolean;
  strict?: boolean;
}): Promise<ReadinessReport> {
  const config = getFirebaseClientRuntimeConfig();
  const firestoreProbe = await getFirestoreProbe(Boolean(options?.fresh));
  const hashSecret = process.env.IDENTIFIER_HASH_SECRET?.trim() || "";
  const serverAuthReady = hasAdminCredentials && hashSecret.length >= 32;
  const groqDb = hasAdminCredentials ? adminDb() : null;
  const [groqConfig, turnstileConfig] = await Promise.all([
    resolveGroqConfig(groqDb).catch(() => ({
      configured: Boolean(process.env.GROQ_API_KEY?.trim()),
    })),
    resolveTurnstileConfig(groqDb).catch(() => ({
      configured: false,
      enabled: false,
      siteKey: "",
    })),
  ]);

  return evaluateReadinessReport({
    firebaseConfigOk: config.valid,
    firestoreProbe,
    hasAdminCredentials,
    serverAuthReady,
    groqConfigured: groqConfig.configured,
    turnstileConfigured: turnstileConfig.configured,
    turnstileRequired: turnstileConfig.enabled,
    turnstileSiteKey: turnstileConfig.siteKey,
    strict: Boolean(options?.strict),
    now: Date.now(),
  });
}
