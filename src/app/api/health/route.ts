import { NextResponse } from "next/server";
import { hasAdminCredentials } from "@/lib/firebase/admin";
import { isTurnstileConfigured, isTurnstileRequiredOnRegister } from "@/lib/security/turnstile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "stp-web",
    timestamp: new Date().toISOString(),
    configuration: {
      firebaseAdmin: hasAdminCredentials,
      gemini: Boolean(process.env.GEMINI_API_KEY),
      turnstile: isTurnstileConfigured(),
      turnstileRequired: isTurnstileRequiredOnRegister(),
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
