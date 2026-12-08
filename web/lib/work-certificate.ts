import type { EvidenceRecord } from "./evidence-client";
import { verifyEvidenceReceipt } from "./evidence-client";

export type WorkCertificate = {
  version: 1;
  program: string;
  genesis: string;
  taskAddress: string;
  worker: string;
  creator: string;
  bounty: { mint: string; amountBaseUnits: string };
  settlement: { signature: string; explorerUrl: string };
  record: EvidenceRecord;
};

export function verifyWorkCertificate(certificate: WorkCertificate, chain: {
  program: string; genesis: string; taskAddress: string; worker: string; creator: string;
  mint: string; amountBaseUnits: string; rubricHash: string; submissionHash: string;
  reasoningHash: string; settlementSignature: string;
}): boolean {
  const { record, settlement, bounty } = certificate;
  return certificate.version === 1 && record.state === "SETTLED" &&
    certificate.program === chain.program && certificate.genesis === chain.genesis && certificate.taskAddress === chain.taskAddress &&
    certificate.worker === chain.worker && certificate.creator === chain.creator && bounty.mint === chain.mint && bounty.amountBaseUnits === chain.amountBaseUnits &&
    record.rubricHash === chain.rubricHash && record.submissionHash === chain.submissionHash &&
    settlement.signature === chain.settlementSignature && record.receipt?.signature === settlement.signature &&
    (record.receipt.verdict as { approved?: unknown } | null)?.approved === true && verifyEvidenceReceipt(record, chain.reasoningHash) === "valid";
}
