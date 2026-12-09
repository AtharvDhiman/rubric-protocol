"use client";

/**
 * /my-work — every matter the connected wallet has posted or worked on.
 *
 * The connected address filters the public ledger. While this tab is visible,
 * refresh it so posted and claimed tasks show new holds and rulings.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { MetaRow } from "@/components/MetaRow";
import { Stamp, stampForState } from "@/components/Stamp";
import { formatUsdc } from "@/lib/solana";
import { formatRecordNumber } from "@/lib/task-id";

interface Row {
  id: string;
  onchainTaskId: string;
  title: string;
  clauseCount: number;
  bountyAmount: string;
  state: string;
  creatorAddress: string;
  workerAddress?: string | null;
  /** Whether a REFUNDED task was refunded by the judge rejecting it (lib/outcome.ts). */
  ruledRefund?: boolean;
}

export default function MyWorkPage() {
  const { publicKey, connected } = useWallet();
  const address = connected ? publicKey?.toBase58() : undefined;
  return <WalletWork key={address ?? "disconnected"} address={address} />;
}

function WalletWork({ address }: { address: string | undefined }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [updates, setUpdates] = useState<string[]>([]);

  useEffect(() => {
    if (!address) return;
    const controller = new AbortController();
    let previous: Map<string, Row> | null = null;
    let pending = false;
    async function refresh() {
      if (pending || controller.signal.aborted) return;
      pending = true;
      try {
        const response = await fetch(`/api/tasks?perPage=50&wallet=${encodeURIComponent(address ?? "")}`, { signal: controller.signal });
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error ?? "failed");
        if (controller.signal.aborted) return;
        const next = (body.tasks as Row[]).filter((row) => row.creatorAddress === address || row.workerAddress === address);
        const changed = previous ? next.filter((row) => previous?.get(row.id)?.state !== row.state) : [];
        if (changed.length) setUpdates(changed.slice(0, 3).map(({ title, state }) => `${title}: ${state.toLowerCase()}`));
        previous = new Map(next.map((row) => [row.id, row]));
        setRows(next);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        pending = false;
      }
    }
    const whenVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    void refresh();
    const poll = window.setInterval(whenVisible, 30_000);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      controller.abort();
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [address]);

  return (
    <article>
      <h1 className="page-title">My work</h1>
      <p className="page-lede">
        Tasks posted or worked on by the connected wallet.
      </p>
      {address && <Link href={`/portfolio/${address}`} className="btn btn-text">View my verified work</Link>}
      <hr className="rule" style={{ marginTop: 24 }} />

      {!address && (
        <p style={{ fontSize: 15, color: "var(--text-muted)", marginTop: 32 }}>
          Connect a wallet to see your matters.
        </p>
      )}

      {address && failed && (
        <p style={{ fontSize: 15, color: "var(--text-muted)", marginTop: 32 }}>
          Updates are temporarily unavailable. This page will retry.
        </p>
      )}

      {address && !failed && rows === null && (
        <p style={{ fontSize: 15, color: "var(--text-muted)", marginTop: 32 }}>
          Loading…
        </p>
      )}

      {address && rows?.length === 0 && (
        <p style={{ fontSize: 15, color: "var(--text-muted)", marginTop: 32 }}>
          Nothing yet.{" "}
          <Link href="/create" style={{ color: "var(--accent)" }}>
            Draft a rubric
          </Link>
          .
        </p>
      )}

      <div role="status">{updates.length > 0 && <ul>{updates.map((update, index) => <li key={index}>{update}</li>)}</ul>}</div>
      <div style={{ marginTop: 24 }}>
        {rows?.map((row) => (
          <Link key={row.id} href={`/task/${row.id}`} className="record-row">
            <span
              className="data"
              style={{ width: 56, flex: "0 0 56px", color: "var(--accent)", fontSize: 13 }}
            >
              {formatRecordNumber(row.onchainTaskId)}
            </span>
            <span style={{ flex: 1, fontSize: 15, fontWeight: 500 }}>{row.title}</span>
            <span className="data" style={{ fontSize: 13 }}>
              {formatUsdc(row.bountyAmount)}
            </span>
            <span style={{ width: 120, flex: "0 0 120px", textAlign: "right" }}>
              <Stamp variant={stampForState(row.state, row.ruledRefund)} small />
            </span>
          </Link>
        ))}
      </div>

      <MetaRow footnote="Your wallet is your identity here." record="RECORD · MY WORK" />
    </article>
  );
}
