import { describe, expect, it, vi } from "vitest";
import { readSettlementHealth } from "./settlement-health";
import { keys } from "./route-test-kit";

const mock = vi.hoisted(() => ({ count: vi.fn(), findMany: vi.fn(), fetchTask: vi.fn(), health: vi.fn() }));
vi.mock("../db", () => ({ prisma: { task: { count: mock.count, findMany: mock.findMany } } }));
vi.mock("./program", () => ({ fetchTask: mock.fetchTask }));
vi.mock("./verifier-health", () => ({ getVerifierHealth: mock.health }));

describe("settlement health sample", () => {
  it("counts held work, distinguishes authorized disputes, and separates unreadable accounts from known mismatches", async () => {
    const open = { state: "HELD", creatorAddress: keys.creator, rubricHash: "rubric", verdictReasoningHash: null };
    mock.count.mockResolvedValueOnce(7).mockResolvedValueOnce(2);
    mock.findMany.mockResolvedValue([1n, 2n, 3n, 4n].map((onchainTaskId) => ({ ...open, onchainTaskId })));
    mock.health.mockResolvedValue({ level: "ok" });
    mock.fetchTask.mockResolvedValueOnce({ state: "submitted", rubricHashHex: "rubric" })
      .mockResolvedValueOnce({ state: "disputed", rubricHashHex: "rubric" })
      .mockResolvedValueOnce({ state: "settled", rubricHashHex: "rubric", reasoningHashHex: "verdict" })
      .mockResolvedValueOnce(null);
    expect(await readSettlementHealth()).toMatchObject({ verifier: "ok", held: 7, operationalHolds: 2,
      sample: { size: 4, matched: 1, disputed: 1, mismatches: 1, unreadable: 1 } });
  });
});
