import { NextResponse } from "next/server";
import { buildLivenessPayload } from "@/lib/health-core.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    buildLivenessPayload(new Date(), process.uptime()),
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
