import "server-only";

import type { Prisma } from "@prisma/client";
import { PublicKey } from "@solana/web3.js";
import { prisma } from "@/lib/db";
import { disputePolicyPda, taskDisputePda, type DisputeRecord } from "@/lib/disputes";
import { toHex } from "@/lib/hash";
import { fetchTask, loadIdl, readOnlyProgram, serverConnection } from "./program";

type Time = { toString(): string };
type RawDispute = {
  openedBy: PublicKey; openedAt: Time; closesAt: Time; reason: string; evidence: string;
  originalHash: number[]; revisionHash: number[] | null;
  decision: { reviewer: PublicKey; approved: boolean; reasoningHash: number[]; decidedAt: Time } | null;
};
type ReadAccount<T> = { fetchNullable(key: PublicKey): Promise<T | null> };
const hex = (bytes: number[]) => toHex(Uint8Array.from(bytes));

export async function readDispute(task: { id: string; creatorAddress: string; onchainTaskId: bigint }) {
  const program = readOnlyProgram();
  const accounts = program.account as unknown as { taskDispute?: ReadAccount<RawDispute>; disputePolicy?: ReadAccount<{ reviewer: PublicKey }> };
  if (!accounts.taskDispute || !accounts.disputePolicy) return null;
  const chain = await fetchTask(new PublicKey(task.creatorAddress), task.onchainTaskId);
  if (!chain?.worker || !chain.submissionHashHex) return null;
  const address = taskDisputePda(chain.address, program.programId);
  const [raw, policy] = await Promise.all([
    accounts.taskDispute.fetchNullable(address), accounts.disputePolicy.fetchNullable(disputePolicyPda(program.programId)),
  ]);
  if (!policy) return null;
  const dispute = raw ? {
    openedBy: raw.openedBy.toBase58(), openedAt: Number(raw.openedAt.toString()), closesAt: Number(raw.closesAt.toString()),
    reason: raw.reason, evidence: raw.evidence, originalHash: hex(raw.originalHash), revisionHash: raw.revisionHash ? hex(raw.revisionHash) : null,
    decision: raw.decision ? {
      reviewer: raw.decision.reviewer.toBase58(), approved: raw.decision.approved,
      reasoningHash: hex(raw.decision.reasoningHash), decidedAt: Number(raw.decision.decidedAt.toString()),
    } : null,
  } : null;
  const submissionHash = dispute?.revisionHash ?? chain.submissionHashHex;
  const [revision, observation] = dispute ? await Promise.all([
    dispute.revisionHash ? publication(task.id, "revision", dispute.revisionHash) : null,
    publication(task.id, "evidence", submissionHash),
  ]) : [null, null];
  const record: DisputeRecord = {
    state: chain.state, taskAddress: chain.address.toBase58(), program: program.programId.toBase58(), address: address.toBase58(),
    reviewer: policy.reviewer.toBase58(), creator: chain.creator.toBase58(), worker: chain.worker.toBase58(),
    submissionHash, dispute, revisionContent: typeof revision === "string" ? revision : null,
    observation: observation as DisputeRecord["observation"],
  };
  return { chain, record };
}

export async function publication(taskId: string, kind: "revision" | "evidence" | "ruling", hash: string) {
  const known = await prisma.disputePublication.findUnique({ where: { taskId_kind_hash: { taskId, kind, hash } } });
  return known?.body ?? null;
}

export async function storePublication(taskId: string, kind: "revision" | "evidence" | "ruling", hash: string, body: Prisma.InputJsonValue) {
  await prisma.disputePublication.createMany({ data: { taskId, kind, hash, body }, skipDuplicates: true });
  return publication(taskId, kind, hash);
}

export async function recoverDisputeSignature(task: PublicKey, reasoningHash: string): Promise<string | null> {
  const idl = loadIdl();
  const instruction = idl.instructions.find(({ name }) => name === "settle_dispute");
  const accounts = instruction?.accounts.flatMap((item) => "accounts" in item ? item.accounts : [item]);
  const taskIndex = accounts?.findIndex(({ name }) => name === "task") ?? -1;
  if (!instruction || taskIndex < 0 || !/^[a-f0-9]{64}$/.test(reasoningHash)) return null;
  const program = new PublicKey(idl.address);
  const rpc = serverConnection();
  for (const { signature, err } of await rpc.getSignaturesForAddress(task, { limit: 8 }, "confirmed")) {
    if (err) continue;
    const tx = await rpc.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    if (!tx?.meta || tx.meta.err) continue;
    const message = tx.transaction.message;
    const keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
    if (message.compiledInstructions.some((ix) => keys.get(ix.programIdIndex)?.equals(program) &&
        keys.get(ix.accountKeyIndexes[taskIndex])?.equals(task) &&
        instruction.discriminator.every((byte, offset) => byte === ix.data[offset]))) return signature;
  }
  return null;
}
