import { ed25519 } from "@noble/curves/ed25519.js";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { agentApprovalMessage, verifyAgentApproval, type AgentApproval } from "./agent-approval";
import { hashVerdictHex } from "./hash";

const secret = new Uint8Array(32).fill(9);
const creator = bs58.encode(ed25519.getPublicKey(secret));
const publicKey = (byte: number) => bs58.encode(ed25519.getPublicKey(new Uint8Array(32).fill(byte)));
const now = 1796740000;
const term = { taskId: "16340594", rubricHash: "b".repeat(64), bountyBaseUnits: "1000000", deadline: now + 3600 };
const scope: AgentApproval = {
  version: 1, creator, genesis: publicKey(2), program: publicKey(3), mint: publicKey(4),
  issuedAt: now - 10, expiresAt: now + 1200, perTaskBaseUnits: "1000000", cumulativeBaseUnits: "2000000",
  tasks: [term, { ...term, taskId: "44890217" }],
};
const authorize = (approval: AgentApproval) => ({
  approval, signature: bs58.encode(ed25519.sign(agentApprovalMessage(approval), secret)),
  expectedApprovalHash: hashVerdictHex(approval), now, task: term,
  genesis: approval.genesis, program: approval.program, creator: approval.creator, mint: approval.mint,
});

describe("wallet-authorized agent spend", () => {
  it("accepts only exact approved terms in the pinned network, program and mint", () => {
    const intent = authorize(scope);
    expect(verifyAgentApproval(intent)).toBe(true);
    expect(verifyAgentApproval({ ...intent, task: { ...term, taskId: "99" } })).toBe(false);
    expect(verifyAgentApproval({ ...intent, task: { ...term, deadline: term.deadline + 1 } })).toBe(false);
    expect(verifyAgentApproval({ ...intent, mint: publicKey(5) })).toBe(false);
    expect(verifyAgentApproval({ ...intent, genesis: publicKey(5) })).toBe(false);
  });

  it("refuses a signed approval with duplicate tasks, excess spend or an expired window", () => {
    expect(verifyAgentApproval(authorize({ ...scope, tasks: [term, term] }))).toBe(false);
    expect(verifyAgentApproval(authorize({ ...scope, perTaskBaseUnits: "999999" }))).toBe(false);
    expect(verifyAgentApproval(authorize({ ...scope, cumulativeBaseUnits: "1999999" }))).toBe(false);
    expect(verifyAgentApproval({ ...authorize(scope), now: scope.expiresAt })).toBe(false);
  });

  it("requires both a valid wallet signature and the operator's pinned approval", () => {
    const intent = authorize(scope);
    const wider = authorize({ ...scope, cumulativeBaseUnits: "3000000" });
    expect(verifyAgentApproval({ ...wider, expectedApprovalHash: intent.expectedApprovalHash })).toBe(false);
    expect(verifyAgentApproval({ ...intent, signature: wider.signature })).toBe(false);
  });
});
