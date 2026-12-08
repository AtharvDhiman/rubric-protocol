import Link from "next/link";
import { evidenceNetworkFailure } from "@/lib/server/evidence-network";
import { loadIdl, serverConnection } from "@/lib/server/program";
import { SealMilestones } from "./SealMilestones";

export const dynamic = "force-dynamic";

export default async function MilestonesPage() {
  const deployment = await (async () => {
    if (process.env.NEXT_PUBLIC_RUBRIC_MILESTONES !== "1") return null;
    try {
      const idl = loadIdl();
      if (!idl.instructions.some(({ name }) => name === "seal_milestone_plan") || await evidenceNetworkFailure()) return null;
      return { genesis: await serverConnection().getGenesisHash(), programAddress: idl.address };
    } catch {
      return null;
    }
  })();

  return (
    <article style={{ maxWidth: 760, margin: "40px auto", padding: "0 16px" }}>
      <h1 style={{ fontSize: "clamp(28px, 5vw, 42px)", fontWeight: 650, marginBottom: 16 }}>Milestone escrow</h1>
      {deployment ? <SealMilestones {...deployment} /> : <p>Milestone sealing is unavailable on this deployment.</p>}
      <p><Link href="/create">Create an individual task</Link></p>
    </article>
  );
}
