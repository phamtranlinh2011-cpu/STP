import { NextResponse } from "next/server";
import { hasAdminCredentials } from "@/lib/firebase/admin";
import {
  getTurnstileSiteKey,
  isTurnstileConfigured,
  isTurnstileRequiredOnRegister,
} from "@/lib/security/turnstile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const hashSecret = process.env.IDENTIFIER_HASH_SECRET?.trim() || "";
  const serverAuthReady = hasAdminCredentials && hashSecret.length >= 32;
  return NextResponse.json({
    status: "ok",
    service: "stp-web",
    timestamp: new Date().toISOString(),
    configuration: {
      firebaseAdmin: hasAdminCredentials,
      serverAuthReady,
      gemini: Boolean(process.env.GEMINI_API_KEY),
      turnstile: isTurnstileConfigured(),
      turnstileRequired: isTurnstileRequiredOnRegister(),
      turnstileSiteKey: getTurnstileSiteKey(),
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
