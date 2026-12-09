import { NextResponse } from "next/server";
import { solanaCluster } from "@/lib/env";
import { getSettlementHealth } from "@/lib/server/settlement-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const { value, stale } = await getSettlementHealth();
    const healthy = !stale && value.verifier === "ok" && !value.sample.mismatches && !value.sample.unreadable && !value.operationalHolds;
    return NextResponse.json({ cluster: solanaCluster(), stale, ...value }, { headers, status: healthy ? 200 : 503 });
  } catch {
    return NextResponse.json({ error: "Settlement health could not be read." }, { headers, status: 503 });
  }
}
