import { PublicKey } from "@solana/web3.js";
import type { EvidenceFinding } from "./evidence";

export const disputePolicyPda = (program: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("dispute_policy")], program)[0];
export const taskDisputePda = (task: PublicKey, program: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("task_dispute"), task.toBytes()], program)[0];

export function disputeActionMessage(action: "stage revision" | "inspect evidence", address: string, dispute: string, hash: string, issuedAt: string): string {
  return ["Rubric dispute", `Action: ${action}`, `Wallet: ${address}`, `Dispute account: ${dispute}`, `Submission SHA-256: ${hash}`, `Issued: ${issuedAt}`].join("\n");
}

export type DisputeRecord = {
  state: string;
  taskAddress: string;
  program: string;
  address: string;
  reviewer: string | null;
  creator: string;
  worker: string;
  submissionHash: string;
  dispute: {
    openedBy: string;
    openedAt: number;
    closesAt: number;
    reason: string;
    evidence: string;
    originalHash: string;
    revisionHash: string | null;
    decision: { reviewer: string; approved: boolean; reasoningHash: string; decidedAt: number } | null;
  } | null;
  revisionContent: string | null;
  observation: { version: 2; rubricHash: string; submissionHash: string; findings: EvidenceFinding[] } | null;
};
