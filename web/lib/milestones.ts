import { PublicKey } from "@solana/web3.js";
import { taskIdBytes } from "./solana";

export function milestonePlanPda(creator: PublicKey, planId: bigint, program: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([new TextEncoder().encode("milestone_plan"), creator.toBytes(), taskIdBytes(planId)], program)[0];
}

export function milestoneMemberPda(task: PublicKey, program: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([new TextEncoder().encode("milestone_member"), task.toBytes()], program)[0];
}
