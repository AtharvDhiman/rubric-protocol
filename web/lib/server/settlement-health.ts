import "server-only";

import { PublicKey } from "@solana/web3.js";
import { prisma } from "../db";
import { OPERATIONAL_PREFIX } from "../holds";
import { withoutSamples } from "../sample-data";
import { singleFlightCache } from "../ttl-cache";
import { fetchTask } from "./program";
import { getVerifierHealth } from "./verifier-health";

export async function readSettlementHealth() {
  const [held, operationalHolds, recent, verifier] = await Promise.all([
    prisma.task.count({ where: withoutSamples({ state: "HELD" }, true) }),
    prisma.task.count({ where: withoutSamples({ state: "HELD", heldReason: { startsWith: OPERATIONAL_PREFIX } }, true) }),
    prisma.task.findMany({
      where: withoutSamples({ state: { not: "PENDING" } }, true),
      select: { state: true, creatorAddress: true, onchainTaskId: true, rubricHash: true, verdictReasoningHash: true },
      orderBy: { updatedAt: "desc" }, take: 12,
    }),
    getVerifierHealth(),
  ]);
  const sampled = await Promise.all(recent.map(async (row) => {
    try {
      const chain = await fetchTask(new PublicKey(row.creatorAddress), row.onchainTaskId);
      if (!chain) return "unreadable";
      if (chain.rubricHashHex !== row.rubricHash || (chain.reasoningHashHex ?? null) !== row.verdictReasoningHash) return "mismatch";
      if (chain.state === "disputed" && (row.state === "HELD" || row.state === "SUBMITTED")) return "disputed";
      const expected = row.state === "HELD" ? "submitted" : row.state.toLowerCase();
      return chain.state === expected ? "matched" : "mismatch";
    } catch { return "unreadable"; }
  }));
  return {
    checkedAt: new Date().toISOString(), verifier: verifier.level, held, operationalHolds,
    sample: { size: recent.length, matched: sampled.filter((x) => x === "matched").length,
      mismatches: sampled.filter((x) => x === "mismatch").length,
      disputed: sampled.filter((x) => x === "disputed").length, unreadable: sampled.filter((x) => x === "unreadable").length },
  };
}

const cache = singleFlightCache<Awaited<ReturnType<typeof readSettlementHealth>>>({ freshMs: 60_000, staleMs: 120_000 });
export const getSettlementHealth = () => cache.get(readSettlementHealth);
