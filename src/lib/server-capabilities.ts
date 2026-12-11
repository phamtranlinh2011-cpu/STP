type Capabilities = {
  firebaseAdmin: boolean;
  gemini: boolean;
  turnstile: boolean;
  turnstileRequired: boolean;
};

let cached: { fetchedAt: number; value: Capabilities } | null = null;
let inFlight: Promise<Capabilities> | null = null;
const TTL_MS = 60_000;

export async function getServerCapabilities(): Promise<Capabilities> {
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) {
    return cached.value;
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const response = await fetch("/api/health", {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error("Health check failed");
      const data = (await response.json()) as {
        configuration?: {
          firebaseAdmin?: boolean;
          gemini?: boolean;
          turnstile?: boolean;
          turnstileRequired?: boolean;
        };
      };
      const value: Capabilities = {
        firebaseAdmin: Boolean(data?.configuration?.firebaseAdmin),
        gemini: Boolean(data?.configuration?.gemini),
        turnstile: Boolean(data?.configuration?.turnstile),
        turnstileRequired: Boolean(data?.configuration?.turnstileRequired),
      };
      cached = { fetchedAt: Date.now(), value };
      return value;
    } catch {
      return { firebaseAdmin: false, gemini: false, turnstile: false, turnstileRequired: false };
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

export async function isFirebaseAdminAvailable(): Promise<boolean> {
  const caps = await getServerCapabilities();
  return caps.firebaseAdmin;
}
