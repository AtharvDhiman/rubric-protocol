"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import bs58 from "bs58";
import { TxFlow, useTxFlow } from "@/components/TxFlow";
import { methodsOf } from "@/lib/anchor-methods";
import { disputeActionMessage, disputePolicyPda, type DisputeRecord } from "@/lib/disputes";
import { encodeArtifact, MAX_ARTIFACT_BYTES, MAX_ARTIFACTS, MAX_EVIDENCE_NOTES, parseEvidence, serializeEvidence } from "@/lib/evidence";
import { fromHex, hashSubmissionHex, hashVerdictHex } from "@/lib/hash";
import { decisionApproves, type ReviewDecision, type ReviewProof } from "@/lib/review";
import { configPda } from "@/lib/solana";
import { useRubricProgram } from "@/lib/useRubricProgram";
import { EvidenceFiles } from "../EvidenceFiles";
import { ReviewPanel } from "../ReviewPanel";

type Status = DisputeRecord & { genesis: string };

async function readStatus(endpoint: string, signal: AbortSignal): Promise<Status> {
  const response = await fetch(endpoint, { signal, cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Dispute status unavailable.");
  return data;
}

export function DisputePanel({ taskId, clauses, evidenceMode }: { taskId: string; clauses: string[]; evidenceMode: boolean }) {
  const endpoint = `/api/v1/tasks/${encodeURIComponent(taskId)}/dispute`;
  const { publicKey, signMessage } = useWallet();
  const { program } = useRubricProgram();
  const { state, busy, run } = useTxFlow();
  const [record, setRecord] = useState<Status | null>(null);
  const [problem, setProblem] = useState("");
  const [working, setWorking] = useState(false);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);

  const refresh = useCallback(async () => {
    try {
      setRecord(await readStatus(endpoint, AbortSignal.timeout(15_000)));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Dispute status unavailable.");
    }
  }, [endpoint]);
  useEffect(() => {
    const load = new AbortController();
    void readStatus(endpoint, AbortSignal.any([load.signal, AbortSignal.timeout(15_000)])).then(setRecord, (error: unknown) => {
      if (!load.signal.aborted) setProblem(error instanceof Error ? error.message : "Dispute status unavailable.");
    });
    return () => load.abort();
  }, [endpoint]);

  async function post(input: Record<string, unknown>) {
    const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(input), signal: AbortSignal.timeout(60_000) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "The dispute request failed.");
    return data;
  }

  async function forWallet() {
    if (!record || !program || !publicKey) throw new Error("Connect the wallet for this step.");
    if (program.programId.toBase58() !== record.program || await program.provider.connection.getGenesisHash() !== record.genesis) {
      throw new Error("The wallet connection does not match the configured test program.");
    }
    return { methods: methodsOf(program), actor: publicKey, task: new PublicKey(record.taskAddress),
      dispute: new PublicKey(record.address), config: configPda(program.programId), policy: disputePolicyPda(program.programId) };
  }

  async function signAction(action: "stage revision" | "inspect evidence", hash: string) {
    if (!record || !publicKey || !signMessage) throw new Error("Connect a wallet that supports message signing.");
    const address = publicKey.toBase58();
    const issuedAt = new Date().toISOString();
    const signature = bs58.encode(await signMessage(new TextEncoder().encode(disputeActionMessage(action, address, record.address, hash, issuedAt))));
    return { address, proof: { signature, issuedAt } };
  }

  async function open() {
    await run(async (tx) => {
      tx.preparing();
      const encoder = new TextEncoder();
      if (!reason.trim() || encoder.encode(reason.trim()).length > 240 || !evidence.trim() || encoder.encode(evidence.trim()).length > 320) {
        throw new Error("Enter a public reason up to 240 UTF-8 bytes and evidence up to 320 bytes.");
      }
      const { methods, actor, task, dispute, config, policy } = await forWallet();
      tx.awaitingSignature();
      const signature = await methods.openDispute(reason.trim(), evidence.trim()).accounts({
        participant: actor, task, dispute, config, policy, systemProgram: SystemProgram.programId,
      }).rpc();
      tx.done(signature, "This task's settlement is paused.");
      await refresh();
    });
  }

  async function revise() {
    await run(async (tx) => {
      tx.preparing();
      const { methods, actor, task, dispute } = await forWallet();
      let content = notes.trim();
      if (evidenceMode) {
        if (!files.length || files.length > MAX_ARTIFACTS || files.reduce((sum, file) => sum + file.size, 0) > MAX_ARTIFACT_BYTES) {
          throw new Error("Choose one to four public files within the 12,000-byte combined limit.");
        }
        content = serializeEvidence(notes, await Promise.all(files.map(async (file) => encodeArtifact(file.name, new Uint8Array(await file.arrayBuffer())))));
        const packet = parseEvidence(content);
        if (!packet.ok) throw new Error(packet.error);
      }
      const hash = hashSubmissionHex(content);
      tx.awaitingSignature();
      const staged = await post({ action: "stage_revision", content, ...await signAction("stage revision", hash) });
      if (staged.submissionHash !== hash) throw new Error("The staged revision hash changed.");
      const signature = await methods.reviseDisputedWork(Array.from(fromHex(hash))).accounts({ worker: actor, task, dispute }).rpc();
      tx.done(signature, "Revision sealed. The original submission stays on record.");
      await refresh();
    });
  }

  async function sendDecision(address: string, decision: ReviewDecision, proof: ReviewProof) {
    if (!record?.observation) throw new Error("Inspect the submitted evidence first.");
    const { methods, actor, task, dispute, config, policy } = await forWallet();
    const evidenceHash = hashVerdictHex(record.observation);
    const staged = await post({ action: "stage_decision", address, decision, proof, evidenceHash });
    if (staged.submissionHash !== record.submissionHash || staged.approved !== decisionApproves(decision) || !/^[a-f0-9]{64}$/.test(staged.reasoningHash)) {
      throw new Error("The reviewed submission or outcome changed. Refresh this record.");
    }
    await methods.decideDispute(Array.from(fromHex(record.submissionHash)), staged.approved, Array.from(fromHex(staged.reasoningHash)))
      .accounts({ reviewer: actor, task, dispute, config, policy }).rpc();
    await refresh();
  }

  async function serverAction(action: "inspect" | "settle") {
    if (!record) return;
    setWorking(true);
    setProblem("");
    try {
      await post(action === "inspect" ? { action, ...await signAction("inspect evidence", record.submissionHash) } : { action });
      await refresh();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The dispute request failed.");
    } finally {
      setWorking(false);
    }
  }

  if (!record) return <p role={problem ? "alert" : "status"}>{problem || "Reading the on-chain dispute status…"}</p>;
  const address = publicKey?.toBase58();
  const dispute = record.dispute;
  const active = Boolean(dispute && record.state === "disputed");
  const pending = active && !dispute?.decision;
  const revision = evidenceMode && record.revisionContent ? parseEvidence(record.revisionContent) : null;

  return (
    <section aria-label="Dispute and submission history" style={{ marginTop: 24 }}>
      <p className="data">{active ? "SETTLEMENT PAUSED" : record.state.toUpperCase()}</p>
      {dispute && <>
        <p>Opened by <code>{dispute.openedBy}</code></p>
        <p>Review window closes <time dateTime={new Date(dispute.closesAt * 1000).toISOString()}>{new Date(dispute.closesAt * 1000).toISOString()}</time>.</p>
        <p>{dispute.reason}</p><p>{dispute.evidence}</p>
        <dl><dt>Original submission SHA-256</dt><dd><code>{dispute.originalHash}</code></dd>
          {dispute.revisionHash && <><dt>Revision SHA-256</dt><dd><code>{dispute.revisionHash}</code></dd></>}</dl>
        {revision?.ok ? <><p>{revision.packet.notes}</p><EvidenceFiles files={revision.packet.artifacts} /></>
          : record.revisionContent && <pre style={{ whiteSpace: "pre-wrap" }}>{record.revisionContent}</pre>}
        {dispute.decision && <p>Signed {dispute.decision.approved ? "approval" : "refund"} by <code>{dispute.decision.reviewer}</code>. Reasoning SHA-256 <code>{dispute.decision.reasoningHash}</code></p>}
      </>}
      {!dispute && record.state === "submitted" && (address === record.creator || address === record.worker) && <>
        <p>Opening a dispute pauses this task or milestone. Its original refund window still applies.</p>
        <label htmlFor="dispute-reason">Public reason</label>
        <textarea id="dispute-reason" className="field" value={reason} maxLength={240} onChange={(e) => setReason(e.target.value)} />
        <label htmlFor="dispute-evidence">Public evidence or reference</label>
        <textarea id="dispute-evidence" className="field" value={evidence} maxLength={320} onChange={(e) => setEvidence(e.target.value)} />
        <button type="button" className="btn btn-primary" disabled={busy || !reason.trim() || !evidence.trim()} onClick={open}>Sign and open dispute</button>
      </>}
      {pending && address === record.worker && !dispute?.revisionHash && <>
        <label htmlFor="revision-notes">{evidenceMode ? "Public revision notes" : "Revised submission"}</label>
        <textarea id="revision-notes" className="field" value={notes} maxLength={evidenceMode ? MAX_EVIDENCE_NOTES : 4000} onChange={(e) => setNotes(e.target.value)} />
        {evidenceMode && <><label htmlFor="revision-files">Complete revised evidence files</label><input id="revision-files" type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></>}
        <p>The reviewer will use this revision and the original sealed criteria.</p>
        <button type="button" className="btn" disabled={busy || (evidenceMode ? !files.length : !notes.trim())} onClick={revise}>Stage and seal revision</button>
      </>}
      {pending && record.reviewer && address === record.reviewer && (record.observation
        ? <ReviewPanel key={record.submissionHash} taskId={taskId} clauses={clauses} findings={record.observation.findings}
            evidenceHash={hashVerdictHex(record.observation)} dispute={{ reviewer: record.reviewer, submit: sendDecision }} />
        : <button type="button" className="btn" disabled={working} onClick={() => void serverAction("inspect")}>Inspect committed evidence</button>)}
      {dispute?.decision && <button type="button" className="btn btn-primary" disabled={working} onClick={() => void serverAction("settle")}>
        {active ? "Settle signed decision" : "Refresh settlement receipt"}
      </button>}
      <button type="button" className="btn btn-text" onClick={() => { setProblem(""); void refresh(); }}>Refresh dispute status</button>
      {working && <p role="status">Waiting for the dispute service…</p>}
      {problem && <p role="alert">{problem}</p>}
      <TxFlow state={state} />
    </section>
  );
}
