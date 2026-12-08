import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { explorerAddressUrl, solanaCluster } from "@/lib/env";
import { readMilestonePlan } from "@/lib/server/milestones";

export const dynamic = "force-dynamic";

const displayState: Record<string, string> = {
  open: "Funded", submitted: "Submitted", settled: "Paid", refunded: "Refunded", unavailable: "Unavailable",
};

export default async function MilestoneReceipt({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const plan = await (async () => {
    try { return await readMilestonePlan(new PublicKey(address)); }
    catch { return null; }
  })();

  return (
    <article style={{ maxWidth: 860, margin: "40px auto", padding: "0 16px", overflowWrap: "anywhere" }}>
      <h1 style={{ fontSize: "clamp(28px, 5vw, 42px)", fontWeight: 650 }}>Milestone escrow</h1>
      {plan ? (
        <>
          <header style={{ borderBottom: "1px solid var(--border)", paddingBlock: 16 }}>
            <p>Sealed on {solanaCluster() === "localnet" ? "the local validator" : solanaCluster()} by <code>{plan.creator}</code>.</p>
            <p><span className="label">TOTAL FUNDED</span>{" "}<strong className="data">{BigInt(plan.totalBounty).toLocaleString("en-US")}</strong> token base units</p>
            <a className="btn btn-text" href={explorerAddressUrl(plan.address)} target="_blank" rel="noreferrer">View plan account on Solana Explorer</a>
          </header>
          <ol style={{ paddingLeft: 22 }}>
            {plan.milestones.map((milestone) => (
              <li key={milestone.taskAddress} style={{ paddingBlock: 20, borderBottom: "1px solid var(--border)", listStyleType: "decimal" }}>
                <h2 style={{ fontSize: 20, fontWeight: 620 }}>
                  {milestone.record ? <Link href={`/task/${milestone.record.id}`} style={{ textDecoration: "underline" }}>{milestone.record.title}</Link> : `Task ${milestone.taskId}`}
                </h2>
                <dl style={{ display: "grid", gridTemplateColumns: "minmax(100px, 145px) minmax(0, 1fr)", gap: "8px 12px", marginBlock: 16 }}>
                  <dt className="label">Task state</dt><dd className="data">{displayState[milestone.state] ?? milestone.state}</dd>
                  <dt className="label">Bounty</dt><dd>{BigInt(milestone.bountyAmount).toLocaleString("en-US")} token base units</dd>
                  <dt className="label">Deadline</dt><dd><time dateTime={milestone.deadline}>{milestone.deadline}</time></dd>
                  <dt className="label">Rubric SHA-256</dt><dd><code>{milestone.rubricHash}</code></dd>
                </dl>
                <a className="btn btn-text" href={explorerAddressUrl(milestone.taskAddress)} target="_blank" rel="noreferrer">View task account on Solana Explorer</a>
              </li>
            ))}
          </ol>
          <Link className="btn btn-text" href={`/api/v1/milestone-plans/${plan.address}`} style={{ marginTop: 12 }}>Open receipt JSON</Link>
        </>
      ) : <p>This milestone plan is unavailable. Check its address and the selected test network.</p>}
    </article>
  );
}
