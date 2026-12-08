import { sha256Bytes, toHex } from "./hash";

export const MAX_DRAFT_BRIEF = 4_000;

export function draftAuthMessage(address: string, brief: string, issuedAt: string): string {
  return [
    "Rubric: draft acceptance criteria",
    "",
    "This sends the work brief to Gemini to suggest editable clauses.",
    `Draft wallet ${address}`,
    `Brief SHA-256 ${toHex(sha256Bytes(brief))}`,
    `Issued ${issuedAt}`,
  ].join("\n");
}
