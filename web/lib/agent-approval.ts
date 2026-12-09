import { ed25519 } from "@noble/curves/ed25519.js";
import bs58 from "bs58";
import { z } from "zod";
import { hashVerdictHex } from "./hash";

const address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const units = z.string().regex(/^[1-9][0-9]{0,19}$/).refine((value) => BigInt(value) <= 0xffffffffffffffffn);
const taskTerm = z.object({
  taskId: units, rubricHash: z.string().regex(/^[a-f0-9]{64}$/),
  bountyBaseUnits: units, deadline: z.number().int().positive().safe(),
}).strict();
const approval = z.object({
  version: z.literal(1), genesis: address, program: address, creator: address, mint: address,
  issuedAt: z.number().int().positive().safe(), expiresAt: z.number().int().positive().safe(),
  perTaskBaseUnits: units, cumulativeBaseUnits: units, tasks: z.array(taskTerm).min(1).max(20),
}).strict();

export type AgentApproval = z.infer<typeof approval>;
export type AgentTaskTerm = z.infer<typeof taskTerm>;

export function agentApprovalMessage(value: AgentApproval): Uint8Array {
  return new TextEncoder().encode(`Rubric authorized agent spending v1\n${hashVerdictHex(value)}`);
}

export function verifyAgentApproval(input: {
  approval: unknown; signature: string; expectedApprovalHash: string; genesis: string;
  program: string; creator: string; mint: string; task: AgentTaskTerm; now: number;
}): boolean {
  try {
    const value = approval.parse(input.approval);
    if (hashVerdictHex(value) !== input.expectedApprovalHash || value.genesis !== input.genesis || value.program !== input.program ||
        value.creator !== input.creator || value.mint !== input.mint || value.issuedAt > input.now || value.expiresAt <= input.now ||
        value.expiresAt > value.issuedAt + 1800 || input.task.deadline <= input.now) return false;
    const ids = new Set(value.tasks.map(({ taskId }) => taskId));
    if (ids.size !== value.tasks.length) return false;
    const cap = BigInt(value.perTaskBaseUnits);
    if (value.tasks.some(({ bountyBaseUnits }) => BigInt(bountyBaseUnits) > cap) ||
        value.tasks.reduce((sum, task) => sum + BigInt(task.bountyBaseUnits), 0n) > BigInt(value.cumulativeBaseUnits)) return false;
    const known = value.tasks.find(({ taskId }) => taskId === input.task.taskId);
    if (!known || hashVerdictHex(known) !== hashVerdictHex(taskTerm.parse(input.task))) return false;
    return ed25519.verify(bs58.decode(input.signature), agentApprovalMessage(value), bs58.decode(value.creator));
  } catch {
    return false;
  }
}
