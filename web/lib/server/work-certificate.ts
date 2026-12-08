import "server-only";

import type { Task } from "@prisma/client";
import { PublicKey } from "@solana/web3.js";
import { explorerTxUrl, solanaCluster } from "../env";
import { isEvidenceRubric } from "../evidence";
import type { EvidenceRecord } from "../evidence-client";
import { isSampleId } from "../sample-data";
import { verifyWorkCertificate, type WorkCertificate } from "../work-certificate";
import { evidenceConfirmationMatches } from "./evidence-network";
import { fetchTask, loadIdl, serverConnection } from "./program";

export async function readWorkCertificate(task: Task): Promise<WorkCertificate | null> {
  if (task.state !== "SETTLED" || isSampleId(task.id) || !isEvidenceRubric(task.clauses) ||
      !task.workerAddress || !task.submissionHash || !task.txSettle || !task.verdictReasoningHash) return null;
  const verdict = task.verdictJson as { evidence?: EvidenceRecord["evidence"]; dispute?: { reviewedSubmissionHash: string } } | null;
  if (!verdict?.evidence) return null;
  const program = loadIdl().address;
  const [chain, genesis, transaction] = await Promise.all([
    fetchTask(new PublicKey(task.creatorAddress), task.onchainTaskId), serverConnection().getGenesisHash(),
    evidenceConfirmationMatches(task.txSettle, verdict.dispute ? "settleDispute" : "settle", task.creatorAddress, task.onchainTaskId),
  ]);
  if (!transaction || chain?.state !== "settled" || chain.approved !== true || !chain.worker || !chain.submissionHashHex || !chain.reasoningHashHex) return null;
  const settlement = { signature: task.txSettle, explorerUrl: explorerTxUrl(task.txSettle) };
  const certificate: WorkCertificate = {
    version: 1, program, genesis, taskAddress: chain.address.toBase58(), worker: task.workerAddress, creator: task.creatorAddress,
    bounty: { mint: task.mint, amountBaseUnits: task.bountyAmount.toString() }, settlement,
    record: {
      version: 1, cluster: solanaCluster(), taskId: task.id, state: task.state,
      rubric: { title: task.title, clauses: task.clauses }, rubricHash: task.rubricHash, submissionHash: task.submissionHash,
      ...(verdict.dispute ? { reviewedSubmissionHash: verdict.dispute.reviewedSubmissionHash } : {}),
      review: { required: false, heldReason: null }, evidence: verdict.evidence,
      receipt: { ...settlement, reasoningHash: task.verdictReasoningHash, verdict },
    },
  };
  return verifyWorkCertificate(certificate, {
    program, genesis, taskAddress: chain.address.toBase58(), worker: chain.worker.toBase58(), creator: chain.creator.toBase58(),
    mint: chain.mint.toBase58(), amountBaseUnits: chain.bountyAmount.toString(), rubricHash: chain.rubricHashHex,
    submissionHash: chain.submissionHashHex, reasoningHash: chain.reasoningHashHex, settlementSignature: task.txSettle,
  }) ? certificate : null;
}
