export type FirestoreProbeResult = {
  ok: boolean;
  mode: "admin" | "client-rest" | "none" | string;
  latencyMs: number | null;
  detail?: string;
};

export type ReadinessEvaluationInput = {
  firebaseConfigOk: boolean;
  firestoreProbe: FirestoreProbeResult;
  hasAdminCredentials: boolean;
  serverAuthReady: boolean;
  geminiConfigured: boolean;
  turnstileConfigured: boolean;
  turnstileRequired: boolean;
  turnstileSiteKey: string;
  strict?: boolean;
  now?: number | Date;
};

export type ReadinessReport = {
  status: "ok" | "degraded";
  probe: "readiness";
  service: "stp-web";
  timestamp: string;
  liveness: {
    status: "ok";
  };
  readiness: {
    status: "ok" | "degraded";
    ready: boolean;
    mode: "full" | "partial" | "client-fallback" | "unavailable";
    degradedReasons: string[];
    checks: {
      firebaseConfig: { ok: boolean; status: "ok" | "degraded" };
      firestore: {
        ok: boolean;
        status: "ok" | "degraded";
        mode: string;
        latencyMs: number | null;
        detail?: string;
      };
      firebaseAdmin: { ok: boolean; configured: boolean; status: "ok" | "degraded" | "unconfigured"; detail?: string };
      serverAuth: { ok: boolean; configured: boolean; status: "ok" | "degraded" | "unconfigured"; detail?: string };
      gemini: { ok: boolean; configured: boolean; status: "ok" | "unconfigured" };
      turnstile: { ok: boolean; configured: boolean; required: boolean; status: "ok" | "degraded" | "unconfigured" };
    };
  };
  configuration: {
    firebaseAdmin: boolean;
    serverAuthReady: boolean;
    gemini: boolean;
    turnstile: boolean;
    turnstileRequired: boolean;
    turnstileSiteKey: string;
  };
  httpStatus: 200 | 503;
};

export declare function buildLivenessPayload(
  now?: Date | number,
  uptimeSeconds?: number | null,
): {
  status: "ok";
  probe: "liveness";
  service: "stp-web";
  uptimeSeconds?: number;
  timestamp: string;
};

export declare function evaluateReadinessReport(input: ReadinessEvaluationInput): ReadinessReport;
