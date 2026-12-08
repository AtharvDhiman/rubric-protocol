import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { solanaCluster } from "@/lib/env";
import { readMilestonePlan } from "@/lib/server/milestones";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return NextResponse.json({ error: "Invalid plan address." }, { status: 400 });
  let key: PublicKey;
  try {
    key = new PublicKey(address);
  } catch {
    return NextResponse.json({ error: "Invalid plan address." }, { status: 400 });
  }
  try {
    const plan = await readMilestonePlan(key);
    return plan ? NextResponse.json({ cluster: solanaCluster(), plan })
      : NextResponse.json({ error: "Milestone plan not found." }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "The milestone plan could not be read from the chain." }, { status: 503 });
  }
}
