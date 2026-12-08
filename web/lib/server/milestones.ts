import "server-only";

import { PublicKey } from "@solana/web3.js";
import { prisma } from "@/lib/db";
import { DEMO_MODE } from "@/lib/demo";
import { toHex } from "@/lib/hash";
import { milestonePlanPda } from "@/lib/milestones";
import { taskPda } from "@/lib/solana";
import { fetchTask, readOnlyProgram } from "./program";

type Integer = { toString(): string };
type PlanAccount = {
  creator: PublicKey;
  planId: Integer;
  mint: PublicKey;
  totalBounty: Integer;
  milestones: Array<{ taskId: Integer; rubricHash: number[]; bountyAmount: Integer; deadline: Integer }>;
};

export async function readMilestonePlan(address: PublicKey) {
  const program = readOnlyProgram();
  const accounts = program.account as unknown as { milestonePlan?: { fetchNullable: (key: PublicKey) => Promise<PlanAccount | null> } };
  const plan = await accounts.milestonePlan?.fetchNullable(address);
  if (!plan || !milestonePlanPda(plan.creator, BigInt(plan.planId.toString()), program.programId).equals(address)) return null;
  const taskIds = plan.milestones.map(({ taskId }) => BigInt(taskId.toString()));
  const [chain, records] = await Promise.all([
    Promise.all(taskIds.map((id) => fetchTask(plan.creator, id))),
    DEMO_MODE ? [] : prisma.task.findMany({
      where: { creatorAddress: plan.creator.toBase58(), onchainTaskId: { in: taskIds }, state: { not: "PENDING" } },
      select: { id: true, onchainTaskId: true, title: true },
    }).catch(() => []),
  ]);
  const milestones = plan.milestones.map((terms, index) => {
    const record = records.find((row) => row.onchainTaskId === taskIds[index]);
    return {
      taskId: terms.taskId.toString(),
      taskAddress: taskPda(plan.creator, taskIds[index], program.programId).toBase58(),
      rubricHash: toHex(Uint8Array.from(terms.rubricHash)),
      bountyAmount: terms.bountyAmount.toString(),
      deadline: new Date(Number(terms.deadline.toString()) * 1000).toISOString(),
      state: chain[index]?.state ?? "unavailable",
      record: record ? { id: record.id, title: record.title } : null,
    };
  });
  return {
    version: 1,
    address: address.toBase58(),
    planId: plan.planId.toString(),
    creator: plan.creator.toBase58(),
    mint: plan.mint.toBase58(),
    totalBounty: plan.totalBounty.toString(),
    milestones,
  };
}
