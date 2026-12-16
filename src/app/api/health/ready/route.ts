import { NextResponse } from "next/server";
import { collectReadinessReport } from "@/lib/health-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const fresh = searchParams.get("fresh") === "1";
  const strict = searchParams.get("strict") === "1";
  const { httpStatus, ...payload } = await collectReadinessReport({ fresh, strict });
  return NextResponse.json(payload, {
    status: httpStatus,
    headers: { "Cache-Control": "no-store" },
  });
}
