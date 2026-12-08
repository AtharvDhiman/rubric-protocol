import { fetchEvidenceRecord, verifyEvidenceReceipt } from "../lib/evidence-client";

const [, , baseUrl, taskId, chainHash] = process.argv;
if (!baseUrl || !taskId) throw new Error("Pass the Rubric app URL and the task record ID. An independently read on-chain reasoning hash is optional.");
const record = await fetchEvidenceRecord(baseUrl, taskId, AbortSignal.timeout(10_000));
const verification = verifyEvidenceReceipt(record, chainHash);
console.log(JSON.stringify({
  taskId: record.taskId, cluster: record.cluster, state: record.state, verification,
  evidenceVersion: record.evidence?.version, reasoningHash: record.receipt?.reasoningHash, explorerUrl: record.receipt?.explorerUrl,
}, null, 2));
if (verification === "invalid") process.exitCode = 1;
