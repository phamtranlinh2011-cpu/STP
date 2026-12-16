import { NextResponse } from "next/server";
import { buildLivenessPayload } from "@/lib/health-core.mjs";
import { collectReadinessReport } from "@/lib/health-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const probe = (searchParams.get("probe") || searchParams.get("type") || "").trim().toLowerCase();
  if (probe === "live" || probe === "liveness") {
    return NextResponse.json(
      buildLivenessPayload(new Date(), process.uptime()),
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const fresh = searchParams.get("fresh") === "1";
  const strict = searchParams.get("strict") === "1";
  const { httpStatus, ...payload } = await collectReadinessReport({ fresh, strict });
  return NextResponse.json(payload, {
    status: httpStatus,
    headers: { "Cache-Control": "no-store" },
  });
}
