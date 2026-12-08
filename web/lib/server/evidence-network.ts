import "server-only";

import { PublicKey } from "@solana/web3.js";
import { parseReviewers } from "../review";
import { taskPda } from "../solana";
import { loadIdl, serverConnection } from "./program";
import type { Failure } from "./judging";

const confirmationInstructions = {
  create: "create_task",
  submit: "submit_work",
  reclaim: "reclaim_expired",
};

export async function evidenceConfirmationMatches(
  signature: string,
  step: keyof typeof confirmationInstructions,
  creatorAddress: string,
  taskId: bigint,
): Promise<boolean> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) return false;
  const idl = loadIdl();
  const program = new PublicKey(idl.address);
  const expectedTask = taskPda(new PublicKey(creatorAddress), taskId, program);
  const instruction = idl.instructions.find((item) => item.name === confirmationInstructions[step]);
  const taskIndex = instruction?.accounts.findIndex((item) => item.name === "task") ?? -1;
  if (!instruction || taskIndex < 0) return false;
  const tx = await serverConnection().getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx?.meta || tx.meta.err) return false;
  const message = tx.transaction.message;
  const keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
  return message.compiledInstructions.some((item) =>
    keys.get(item.programIdIndex)?.equals(program) &&
    keys.get(item.accountKeyIndexes[taskIndex])?.equals(expectedTask) &&
    instruction.discriminator.every((byte, offset) => byte === item.data[offset])
  );
}

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export function hasIndependentReviewer(...excluded: string[]): boolean {
  return parseReviewers(process.env.REVIEWER_ADDRESSES).addresses.some((address) => {
    if (excluded.includes(address)) return false;
    try {
      return PublicKey.isOnCurve(new PublicKey(address).toBytes());
    } catch {
      return false;
    }
  });
}

export async function evidenceNetworkFailure(): Promise<Failure | null> {
  const cluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "devnet";
  const blocked = {
    status: 403,
    body: { code: "EVIDENCE_DEVNET_ONLY", error: "Evidence tasks require Solana Devnet." },
  };
  if (cluster !== "devnet") return blocked;
  try {
    return await serverConnection().getGenesisHash() === DEVNET_GENESIS ? null : blocked;
  } catch {
    return {
      status: 503,
      body: { code: "EVIDENCE_NETWORK_UNAVAILABLE", error: "Could not verify the Devnet connection." },
    };
  }
}
