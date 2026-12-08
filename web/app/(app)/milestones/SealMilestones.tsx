"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BN } from "@anchor-lang/core";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { z } from "zod";
import { TxFlow, useTxFlow } from "@/components/TxFlow";
import { methodsOf } from "@/lib/anchor-methods";
import { fromHex, hashRubricHex } from "@/lib/hash";
import { milestoneMemberPda, milestonePlanPda } from "@/lib/milestones";
import { configPda, escrowAddress, taskPda } from "@/lib/solana";
import { useRubricProgram } from "@/lib/useRubricProgram";

const record = z.object({
  title: z.string(), clauses: z.array(z.string()), rubricHash: z.string().regex(/^[a-f0-9]{64}$/),
  creatorAddress: z.string(), mint: z.string(), state: z.literal("OPEN"),
  onchainTaskId: z.string().regex(/^\d+$/), bountyAmount: z.string().regex(/^\d+$/),
  deadline: z.string().datetime(),
});
type TaskRecord = z.infer<typeof record>;

export function SealMilestones({ genesis, programAddress }: { genesis: string; programAddress: string }) {
  const router = useRouter();
  const { publicKey } = useWallet();
  const { program } = useRubricProgram();
  const { state, run, busy, reset } = useTxFlow();
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [preview, setPreview] = useState<TaskRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function loadPreview() {
    setPreview(null);
    setMessage("");
    const ids = [first.trim(), second.trim()];
    if (new Set(ids).size !== 2 || ids.some((id) => !/^[A-Za-z0-9_-]{1,80}$/.test(id))) {
      setMessage("Enter two different task record IDs from the end of their task URLs.");
      return;
    }
    setLoading(true);
    try {
      const tasks = await Promise.all(ids.map(async (id) => {
        const response = await fetch(`/api/tasks/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10_000) });
        if (!response.ok) throw new Error("Both task records must be accessible.");
        const parsed = record.safeParse((await response.json()).task);
        if (!parsed.success) throw new Error("Both tasks must be funded and open.");
        if (hashRubricHex(parsed.data) !== parsed.data.rubricHash) throw new Error("A record's clauses do not match its rubric hash.");
        return parsed.data;
      }));
      if (!publicKey || tasks.some((task) => task.creatorAddress !== publicKey.toBase58())) throw new Error("Connect the wallet that posted both tasks.");
      setPreview(tasks);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The task records could not be read.");
    } finally {
      setLoading(false);
    }
  }

  async function seal() {
    if (!preview || !program || !publicKey || busy) return;
    await run(async (tx) => {
      tx.preparing();
      if (program.programId.toBase58() !== programAddress || await program.provider.connection.getGenesisHash() !== genesis) {
        throw new Error("The wallet connection does not match the configured test program.");
      }
      if (preview.some((task) => task.creatorAddress !== publicKey.toBase58())) throw new Error("Connect the wallet that posted both tasks.");
      const planId = new BN(crypto.getRandomValues(new Uint8Array(8)));
      const plan = milestonePlanPda(publicKey, BigInt(planId.toString()), program.programId);
      const children = preview.map((task) => {
        const key = taskPda(publicKey, BigInt(task.onchainTaskId), program.programId);
        return {
          key,
          escrow: escrowAddress(key, new PublicKey(task.mint)),
          member: milestoneMemberPda(key, program.programId),
          terms: {
            taskId: new BN(task.onchainTaskId), rubricHash: Array.from(fromHex(task.rubricHash)),
            bountyAmount: new BN(task.bountyAmount), deadline: new BN(Date.parse(task.deadline) / 1000),
          },
        };
      });
      const [a, b] = children;
      tx.awaitingSignature();
      const signature = await methodsOf(program).sealMilestonePlan(planId, children.map(({ terms }) => terms)).accounts({
        creator: publicKey, config: configPda(program.programId), plan,
        firstTask: a.key, firstEscrow: a.escrow, firstMember: a.member,
        secondTask: b.key, secondEscrow: b.escrow, secondMember: b.member,
        systemProgram: SystemProgram.programId,
      }).rpc();
      tx.done(signature, "Both milestone terms are sealed.");
      router.push(`/milestones/${plan.toBase58()}`);
    });
  }

  return (
    <>
      <p>Link two open tasks you already funded. Each milestone pays or refunds from its own escrow.</p>
      <div style={{ display: "grid", gap: 12, marginBlock: 24 }}>
        <label htmlFor="first-milestone">First task record ID</label>
        <input id="first-milestone" className="field" value={first} disabled={busy || loading} onChange={(event) => { setFirst(event.target.value); setPreview(null); reset(); }} />
        <label htmlFor="second-milestone">Second task record ID</label>
        <input id="second-milestone" className="field" value={second} disabled={busy || loading} onChange={(event) => { setSecond(event.target.value); setPreview(null); reset(); }} />
      </div>
      <button type="button" className="btn" disabled={!publicKey || loading || busy} onClick={loadPreview}>Review milestone terms</button>
      {!publicKey && <p>Connect the wallet that posted both tasks.</p>}
      {loading && <p role="status">Reading both task records…</p>}
      {message && <p role="alert">{message}</p>}
      {preview && (
        <section aria-label="Milestone terms" style={{ marginBlock: 24, overflowWrap: "anywhere" }}>
          <ol>
            {preview.map((task) => (
              <li key={task.onchainTaskId} style={{ marginBlock: 16 }}>
                <h2>{task.title}</h2>
                <p>{task.bountyAmount} token base units · deadline <time dateTime={task.deadline}>{task.deadline}</time></p>
                <p>Rubric SHA-256 <code>{task.rubricHash}</code></p>
                <ol>{task.clauses.map((clause, index) => <li key={index}>{clause}</li>)}</ol>
              </li>
            ))}
          </ol>
          <button type="button" className="btn btn-primary" disabled={busy || !program} onClick={seal}>Sign and seal milestone plan</button>
        </section>
      )}
      <TxFlow state={state} />
    </>
  );
}
