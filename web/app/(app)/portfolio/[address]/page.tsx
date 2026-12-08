import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { prisma } from "@/lib/db";
import { DEMO_MODE } from "@/lib/demo";
import { readWorkCertificate } from "@/lib/server/work-certificate";
import type { WorkCertificate } from "@/lib/work-certificate";

export const dynamic = "force-dynamic";

export default async function PortfolioPage({ params, searchParams }: {
  params: Promise<{ address: string }>; searchParams: Promise<{ after?: string }>;
}) {
  const { address } = await params;
  const { after } = await searchParams;
  let valid = false;
  try { valid = new PublicKey(address).toBase58() === address; } catch { /* Display the invalid-address state. */ }
  let certificates: WorkCertificate[] = [];
  let next: string | undefined;
  let unavailable = false;
  if (valid && !DEMO_MODE) {
    try {
      const size = 8;
      const rows = await prisma.task.findMany({
        where: { workerAddress: address, state: "SETTLED", ...(typeof after === "string" ? { id: { lt: after } } : {}) },
        orderBy: { id: "desc" }, take: size + 1,
      });
      const results = await Promise.allSettled(rows.slice(0, size).map(readWorkCertificate));
      certificates = results.flatMap((item) => item.status === "fulfilled" && item.value ? [item.value] : []);
      unavailable = results.some((item) => item.status === "rejected");
      if (rows.length > size) next = rows[size - 1].id;
    } catch { unavailable = true; }
  }

  return (
    <article style={{ overflowWrap: "anywhere" }}>
      <h1 className="page-title">Verified work</h1>
      {valid && <p>Worker wallet <code>{address}</code></p>}
      {!valid && <p role="alert">Enter a valid Solana wallet address.</p>}
      {unavailable && <p role="status">Some records could not be checked. Reload to try again.</p>}
      {valid && !certificates.length && !unavailable && <p>No verified evidence payouts on this page.</p>}
      {certificates.length > 0 && <ul>{certificates.map(({ record, bounty, settlement }) => (
        <li key={record.taskId} style={{ margin: "20px 0" }}>
          <h2><Link href={`/task/${record.taskId}`}>{record.rubric.title}</Link></h2>
          <p>{record.cluster} · {bounty.amountBaseUnits} bounty base units</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <a href={settlement.explorerUrl}>Confirmed transaction</a>
            <Link href={`/api/v1/tasks/${record.taskId}/evidence`}>Evidence receipt</Link>
            <a href={`/api/v1/tasks/${record.taskId}/certificate?download=1`}>Download certificate</a>
          </div>
        </li>
      ))}</ul>}
      {next && <Link href={`/portfolio/${address}?after=${encodeURIComponent(next)}`} className="btn">Next page</Link>}
    </article>
  );
}
