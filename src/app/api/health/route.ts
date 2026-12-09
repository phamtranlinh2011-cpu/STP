import { NextResponse } from "next/server";
import { hasAdminCredentials } from "@/lib/firebase/admin";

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
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
