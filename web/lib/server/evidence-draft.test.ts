import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import bs58 from "bs58";
import { EXAMPLE_CSV_CLAUSE, EXAMPLE_PDF_CLAUSE } from "../evidence";
import { draftAuthMessage } from "../evidence-draft-intent";
import { makeReviewer, postRequest } from "./route-test-kit";

const generate = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({ GoogleGenAI: class { models = { generateContent: generate }; } }));

import { POST } from "@/app/api/v1/rubric-drafts/route";
import { validateEvidenceDraft } from "../evidence-draft";

const brief = "Provide a CSV with 2 rows, a PDF summary, and public verification notes.";
const valid = {
  title: "  Export the acceptance report  ", clauses: [
    { evidenceType: "csv", criterion: EXAMPLE_CSV_CLAUSE },
    { evidenceType: "pdf", criterion: EXAMPLE_PDF_CLAUSE },
    { evidenceType: "human", criterion: "Check that the notes name the original dataset and the date it was exported." },
  ],
};
let drafter: ReturnType<typeof makeReviewer>;

beforeEach(() => {
  generate.mockReset();
  drafter = makeReviewer();
  vi.stubEnv("RUBRIC_EVIDENCE_AI", "1");
  vi.stubEnv("GEMINI_API_KEY", "simulated-provider");
  vi.stubEnv("GEMINI_MODEL", "simulated-model");
  vi.stubEnv("RUBRIC_DRAFTER_ADDRESSES", drafter.address);
});
afterEach(() => vi.unstubAllEnvs());

function body(text = brief, signedText = text, issuedAt = new Date().toISOString()) {
  const signature = bs58.encode(ed25519.sign(new TextEncoder().encode(draftAuthMessage(drafter.address, signedText, issuedAt)), drafter.keypair.secretKey.slice(0, 32)));
  return { address: drafter.address, brief: text, proof: { signature, issuedAt } };
}

describe("draft generation with a simulated model", () => {
  it("validates tagged evidence and returns editable clauses to the signed wallet", async () => {
    generate.mockResolvedValue({ text: JSON.stringify(valid) });
    const input = body();
    const response = await POST(postRequest(input));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      title: "Export the acceptance report", clauses: valid.clauses.map(({ criterion }) => criterion), model: "simulated-model",
    });
    expect(generate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ contents: JSON.stringify({ brief }) }));
    expect((await POST(postRequest(input))).status).toBe(409);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("refuses stale or changed work briefs without asking Gemini", async () => {
    expect((await POST(postRequest(body("Altered text", brief)))).status).toBe(401);
    expect((await POST(postRequest(body(brief, brief, "2025-01-01T00:00:00.000Z")))).status).toBe(401);
    expect(generate).not.toHaveBeenCalled();
  });

  it("keeps manual drafting available when the model or entitlement is unavailable", async () => {
    const request = body();
    vi.stubEnv("RUBRIC_DRAFTER_ADDRESSES", makeReviewer().address);
    expect((await POST(postRequest(request))).status).toBe(403);
    expect(generate).not.toHaveBeenCalled();
    vi.stubEnv("RUBRIC_DRAFTER_ADDRESSES", drafter.address);
    generate.mockRejectedValue(new Error("provider credential or private error"));
    const failed = await POST(postRequest(request));
    expect(failed.status).toBe(502);
    expect(JSON.stringify(await failed.json())).not.toContain("provider credential");
    vi.stubEnv("RUBRIC_EVIDENCE_AI", "0");
    expect((await POST(postRequest(body()))).status).toBe(503);
  });

  it("rejects malformed JSON from the model", async () => {
    generate.mockResolvedValue({ text: '{ "verdict": "approve" }' });
    expect((await POST(postRequest(body()))).status).toBe(502);
  });

  it("enforces the typed syntax and a human-review criterion at the model boundary", () => {
    expect(() => validateEvidenceDraft({ title: "Bad", clauses: [valid.clauses[0]] })).toThrow(/human review/);
    expect(() => validateEvidenceDraft({ ...valid, clauses: [valid.clauses[0], { evidenceType: "human", criterion: EXAMPLE_PDF_CLAUSE }] })).toThrow(/evidence type/);
    expect(() => validateEvidenceDraft({ ...valid, clauses: [{ evidenceType: "csv", criterion: EXAMPLE_CSV_CLAUSE.replace("rows>=2", "rows>=0") }, valid.clauses[2]] })).toThrow(/invalid evidence/);
  });
});
