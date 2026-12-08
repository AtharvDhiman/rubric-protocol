import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicKey } from "@solana/web3.js";
import type { Ready } from "./judging";
import { encodeArtifact, EXAMPLE_CSV_CLAUSE, serializeEvidence } from "../evidence";
import { hashSubmissionHex } from "../hash";
import { keys, makeOnChain, makeTask } from "./route-test-kit";

const mocks = vi.hoisted(() => ({
  updateMany: vi.fn(), runVerdict: vi.fn(), getGenesisHash: vi.fn(), court: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: { task: { updateMany: mocks.updateMany } } }));
vi.mock("@/lib/verifier", () => ({ runVerdict: mocks.runVerdict }));
vi.mock("./program", () => ({ serverConnection: () => ({ getGenesisHash: mocks.getGenesisHash }) }));
vi.mock("@/lib/evidence-court-gemini", () => ({ configuredCourtModels: () => ({
  assessor: { model: "fixture", run: mocks.court }, checker: { model: "fixture", run: mocks.court },
}) }));

import { holdEvidenceTask } from "./evidence-review";
import { evidenceNetworkFailure } from "./evidence-network";

const notes = "The verification ran against the committed CSV.";
const clauses = [EXAMPLE_CSV_CLAUSE, "Name the source used in the verification notes."];
const submissionContent = serializeEvidence(notes, [
  encodeArtifact("results.csv", new TextEncoder().encode("id,status\n1,ok\n")),
]);
const ready = {
  task: makeTask({ clauses, submissionContent, state: "SUBMITTED" }),
  creator: new PublicKey(keys.creator),
  onChain: makeOnChain({ submissionHashHex: hashSubmissionHex(submissionContent) }),
} as Ready;

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("RUBRIC_EVIDENCE_AI", "1");
  vi.stubEnv("GEMINI_API_KEY", "test-model-seam");
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("evidence review handoff", () => {
  it("stores the deterministic report before asking for advice and keeps its failed result", async () => {
    mocks.runVerdict.mockImplementation(async () => {
      expect(mocks.updateMany.mock.calls[0][0].data.state).toBe("HELD");
      return {
        outcome: "approved",
        model: "test-adapter",
        clauses: [{ index: 0, passed: true, reason: "The notes mention the committed CSV." }],
      };
    });
    const result = await holdEvidenceTask(ready);
    expect(mocks.runVerdict).toHaveBeenCalledWith(
      { title: ready.task.title, clauses: [clauses[1]] },
      { content: notes, workerAddress: keys.worker },
      expect.objectContaining({ provider: "gemini", fallbackModel: null }),
    );
    expect(result).toMatchObject({
      outcome: "needs_manual_review",
      evidence: {
        findings: [{ index: 0, passed: false, rows: 1 }],
        advisory: { clauses: [{ index: 1, passed: true }] },
      },
    });
    expect(mocks.updateMany.mock.calls[1][0].where).toEqual({ id: ready.task.id, state: "HELD" });
  });

  it("keeps the hold without AI when the model is unavailable", async () => {
    mocks.runVerdict.mockResolvedValue({ outcome: "needs_manual_review" });
    expect(await holdEvidenceTask(ready)).toMatchObject({
      outcome: "needs_manual_review", evidence: { findings: [{ passed: false }] },
    });
    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
  });

  it("skips the model for retries and when the model is disabled", async () => {
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    await holdEvidenceTask(ready);
    vi.stubEnv("RUBRIC_EVIDENCE_AI", "0");
    await holdEvidenceTask(ready);
    expect(mocks.runVerdict).not.toHaveBeenCalled();
  });

  it("keeps typed results authoritative and records the two advisory roles after hold", async () => {
    const extended = { ...ready, task: { ...ready.task, clauses: [...clauses, "[evidence:v2] PNG missing.png width=1 height=1"] } };
    mocks.court.mockImplementation(async (prompt) => {
      expect(mocks.updateMany.mock.calls[0][0].data.state).toBe("HELD");
      expect(prompt.clauses).toEqual([{ index: 1, criterion: clauses[1] }]);
      return { findings: [{ index: 1, result: "supports", citations: ["note-1"], rationale: "The notes name their CSV source." }] };
    });
    const result = await holdEvidenceTask(extended);
    expect(mocks.court).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      outcome: "needs_manual_review", evidence: { findings: [{ passed: false }, { passed: false }] },
      court: { sameModel: true, clauses: [{ index: 1, status: "agreed" }] },
    });
    expect(mocks.updateMany.mock.calls[1][0].where).toEqual({ id: ready.task.id, state: "HELD" });
  });
});

describe("evidence cluster guard", () => {
  it("requires Devnet configuration and its actual genesis", async () => {
    vi.stubEnv("NEXT_PUBLIC_SOLANA_CLUSTER", "mainnet");
    expect(await evidenceNetworkFailure()).toMatchObject({ status: 403 });
    expect(mocks.getGenesisHash).not.toHaveBeenCalled();
    vi.stubEnv("NEXT_PUBLIC_SOLANA_CLUSTER", "devnet");
    mocks.getGenesisHash.mockResolvedValueOnce("5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d")
      .mockResolvedValueOnce("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
    expect(await evidenceNetworkFailure()).toMatchObject({ status: 403 });
    expect(await evidenceNetworkFailure()).toBeNull();
  });

  it("fails closed when the RPC cannot confirm its genesis", async () => {
    vi.stubEnv("NEXT_PUBLIC_SOLANA_CLUSTER", "devnet");
    mocks.getGenesisHash.mockRejectedValueOnce(new Error("offline"));
    expect(await evidenceNetworkFailure()).toMatchObject({ status: 503 });
  });

  it("allows an explicit development loopback validator and refuses the same setting in production", async () => {
    const local = "AzzDt6DYG2B82XJMcigSex9vvHP7fNNuskjAsEjmEaBQ";
    vi.stubEnv("NEXT_PUBLIC_SOLANA_CLUSTER", "localnet");
    vi.stubEnv("NEXT_PUBLIC_RPC_URL", "http://127.0.0.1:5888");
    vi.stubEnv("RUBRIC_EVIDENCE_LOCAL_GENESIS", local);
    vi.stubEnv("NODE_ENV", "development");
    mocks.getGenesisHash.mockResolvedValueOnce(local).mockResolvedValueOnce("other-network");
    expect(await evidenceNetworkFailure()).toBeNull();
    expect(await evidenceNetworkFailure()).toMatchObject({ status: 403 });
    vi.stubEnv("NODE_ENV", "production");
    expect(await evidenceNetworkFailure()).toMatchObject({ status: 403 });
    expect(mocks.getGenesisHash).toHaveBeenCalledTimes(2);
  });
});
