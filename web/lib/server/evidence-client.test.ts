import { afterEach, describe, expect, it, vi } from "vitest";
import capture from "../../../docs/winter-rubric-v2/payout-receipt.json";
import { fetchEvidenceRecord, verifyEvidenceReceipt, type EvidenceRecord } from "../evidence-client";
import { hashVerdictHex } from "../hash";
import { verifyWorkCertificate, type WorkCertificate } from "../work-certificate";

const sample = (): EvidenceRecord => ({
  version: 1, cluster: "localnet", taskId: capture.record, state: capture.state,
  rubric: capture.rubric, rubricHash: capture.verdict.evidence.rubricHash,
  submissionHash: capture.verdict.evidence.submissionHash,
  review: { required: false, heldReason: null },
  evidence: structuredClone(capture.verdict.evidence) as EvidenceRecord["evidence"],
  receipt: { reasoningHash: capture.reasoningHash, signature: capture.settlement, explorerUrl: "", verdict: structuredClone(capture.verdict) },
});
afterEach(() => vi.unstubAllGlobals());

describe("receipt client", () => {
  it("verifies a captured v2 receipt, its independent wallet proof, and the reasoning hash", () => {
    expect(verifyEvidenceReceipt(sample(), capture.reasoningHash)).toBe("valid");
    expect(verifyEvidenceReceipt(sample(), "0".repeat(64))).toBe("invalid");
  });

  it("rejects changed evidence and a forged signature even if its verdict hash is recomputed", () => {
    const changed = sample();
    changed.evidence!.findings[0].passed = false;
    expect(verifyEvidenceReceipt(changed)).toBe("invalid");
    const forged = sample();
    const receipt = forged.receipt!;
    const verdict = receipt.verdict as typeof capture.verdict;
    verdict.reviewProof.signature = "1".repeat(64);
    receipt.reasoningHash = hashVerdictHex(verdict);
    expect(verifyEvidenceReceipt(forged)).toBe("invalid");
  });

  it("recognizes legacy evidence and an unsettled review", () => {
    const record = sample();
    const { rubricHash: _, ...rest } = record.evidence!;
    expect(_).toBe(record.rubricHash);
    record.evidence = { ...rest, version: 1 };
    const verdict = { evidence: record.evidence, summary: "Legacy fixture." };
    record.receipt = { ...record.receipt!, verdict, reasoningHash: hashVerdictHex(verdict) };
    expect(verifyEvidenceReceipt(record)).toBe("valid");
    expect(verifyEvidenceReceipt({ ...record, state: "HELD", receipt: null })).toBe("pending");
  });

  it("reads the versioned evidence endpoint and refuses a different record", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(sample())).mockResolvedValueOnce(Response.json(sample()));
    vi.stubGlobal("fetch", fetcher);
    expect(await fetchEvidenceRecord("http://127.0.0.1:4317", capture.record)).toEqual(sample());
    expect(fetcher.mock.calls[0][0].pathname).toBe(`/api/v1/tasks/${capture.record}/evidence`);
    await expect(fetchEvidenceRecord("http://127.0.0.1:4317", "other")).rejects.toThrow("Unexpected evidence record.");
  });
});

describe("work certificates", () => {
  it("requires an approved receipt and matching independent chain details", () => {
    const record = sample();
    const chain = {
      program: "fixture-program", genesis: "fixture-genesis", taskAddress: capture.task,
      worker: "fixture-worker", creator: "fixture-creator", mint: "fixture-mint", amountBaseUnits: "1000000",
      rubricHash: record.rubricHash, submissionHash: record.submissionHash!, reasoningHash: capture.reasoningHash,
      settlementSignature: capture.settlement,
    };
    const certificate: WorkCertificate = {
      version: 1, program: chain.program, genesis: chain.genesis, taskAddress: chain.taskAddress,
      worker: chain.worker, creator: chain.creator, bounty: { mint: chain.mint, amountBaseUnits: chain.amountBaseUnits },
      settlement: { signature: capture.settlement, explorerUrl: "" }, record,
    };
    expect(verifyWorkCertificate(certificate, chain)).toBe(true);
    expect(verifyWorkCertificate({ ...certificate, worker: "other-worker" }, chain)).toBe(false);
    expect(verifyWorkCertificate({ ...certificate, genesis: "other-network" }, chain)).toBe(false);
    expect(verifyWorkCertificate({ ...certificate, record: { ...record, state: "REFUNDED" } }, chain)).toBe(false);
    expect(verifyWorkCertificate(certificate, { ...chain, settlementSignature: "other-transaction" })).toBe(false);
    expect(verifyWorkCertificate(certificate, { ...chain, reasoningHash: "f".repeat(64) })).toBe(false);
  });
});
