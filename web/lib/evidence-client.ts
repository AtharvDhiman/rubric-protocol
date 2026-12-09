import { ed25519 } from "@noble/curves/ed25519.js";
import bs58 from "bs58";
import { hashVerdictHex, hashRubricHex } from "./hash";
import { decisionHash, reviewAuthMessage, reviewerOfModel, validateDecision } from "./review";
import type { EvidenceFinding } from "./evidence";
import type { CourtRecord } from "./evidence-court";

type Evidence = {
  version: 1 | 2;
  rubricHash?: string;
  submissionHash: string;
  findings: EvidenceFinding[];
};

export type EvidenceRecord = {
  version: 1;
  cluster: string;
  taskId: string;
  state: string;
  rubric: { title: string; clauses: string[] };
  rubricHash: string;
  submissionHash: string | null;
  reviewedSubmissionHash?: string;
  review: { required: boolean; heldReason: string | null };
  evidence: Evidence | null;
  duplicateArtifacts?: { sha256: string; files: string[] }[];
  court?: CourtRecord;
  receipt: { reasoningHash: string; signature: string; explorerUrl: string; verdict: unknown } | null;
};

export async function fetchEvidenceRecord(baseUrl: string, taskId: string, signal?: AbortSignal): Promise<EvidenceRecord> {
  const url = new URL(`/api/v1/tasks/${encodeURIComponent(taskId)}/evidence`, baseUrl);
  const response = await fetch(url, { headers: { accept: "application/json" }, signal });
  if (!response.ok) throw new Error(`Evidence request failed with HTTP ${response.status}.`);
  const record = await response.json();
  if (record?.version !== 1 || record?.taskId !== taskId) throw new Error("Unexpected evidence record.");
  return record;
}

export type ReceiptVerification = "pending" | "valid" | "invalid";

/** Pass a reasoning hash read independently from the selected Solana task. */
export function verifyEvidenceReceipt(record: EvidenceRecord, onchainReasoningHash?: string): ReceiptVerification {
  try {
    const { receipt, evidence } = record;
    if (hashRubricHex(record.rubric) !== record.rubricHash) return "invalid";
    if (!receipt) return onchainReasoningHash ? "invalid" : "pending";
    if (!evidence || (record.reviewedSubmissionHash ?? record.submissionHash) !== evidence.submissionHash) return "invalid";
    if (hashVerdictHex(receipt.verdict) !== receipt.reasoningHash ||
        (onchainReasoningHash !== undefined && receipt.reasoningHash !== onchainReasoningHash)) return "invalid";

    const verdict = receipt.verdict as Record<string, unknown>;
    if (hashVerdictHex(verdict.evidence) !== hashVerdictHex(evidence)) return "invalid";
    if (record.reviewedSubmissionHash !== undefined) {
      const dispute = verdict.dispute as { originalHash?: string; reviewedSubmissionHash?: string } | undefined;
      if (!dispute || dispute.originalHash !== record.submissionHash || dispute.reviewedSubmissionHash !== record.reviewedSubmissionHash) return "invalid";
    }
    if (evidence.version === 1) return "valid";
    if (evidence.version !== 2 || evidence.rubricHash !== record.rubricHash) return "invalid";

    const decision = validateDecision(verdict, record.rubric.clauses.length);
    const address = reviewerOfModel(verdict.model);
    const proof = verdict.reviewProof as Record<string, unknown> | undefined;
    const evidenceHash = hashVerdictHex(evidence);
    if (!decision.ok || !address || !proof || proof.evidenceHash !== evidenceHash ||
        typeof proof.issuedAt !== "string" || typeof proof.signature !== "string") return "invalid";
    const signedHash = decisionHash(decision.value, evidenceHash);
    if (signedHash !== proof.decisionHash) return "invalid";
    const message = reviewAuthMessage({ taskId: record.taskId, reviewerAddress: address, decisionHash: signedHash, issuedAt: proof.issuedAt });
    return ed25519.verify(bs58.decode(proof.signature), new TextEncoder().encode(message), bs58.decode(address)) ? "valid" : "invalid";
  } catch {
    return "invalid";
  }
}
