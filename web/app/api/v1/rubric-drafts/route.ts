import { NextResponse } from "next/server";
import { z } from "zod";
import { draftAuthMessage, MAX_DRAFT_BRIEF } from "@/lib/evidence-draft-intent";
import { draftEvidenceRubric, evidenceDraftEnabled } from "@/lib/evidence-draft";
import { isReviewer, parseReviewers } from "@/lib/review";
import { verifyWalletProof } from "@/lib/server/review-auth";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_REQUEST_BYTES = 25_000;
const COOLDOWN_MS = 30_000;
const lastRequest = new Map<string, { received: number; issued: number }>();
const payload = z.object({
  address: z.string().max(44),
  brief: z.string().trim().min(1).max(MAX_DRAFT_BRIEF),
  proof: z.object({ signature: z.string().max(88), issuedAt: z.string().max(30) }).optional(),
}).strict();

const problem = (error: string, status: number) => NextResponse.json({ error }, { status });

async function checkedBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let received = 0;
  let text = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return JSON.parse(text + decoder.decode());
      received += chunk.value.length;
      if (received > MAX_REQUEST_BYTES) return null;
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function POST(request: Request) {
  const drafters = parseReviewers(process.env.RUBRIC_DRAFTER_ADDRESSES);
  if (!evidenceDraftEnabled() || !drafters.addresses.length) {
    return problem("AI drafting is unavailable on this deployment. You can draft clauses by hand.", 503);
  }
  const parsed = payload.safeParse(await checkedBody(request).catch(() => null));
  if (!parsed.success) return problem("Send a work brief of 1–4,000 characters and a supported wallet proof.", 400);
  const { address, brief, proof } = parsed.data;
  if (!isReviewer(address, drafters)) return problem("This wallet does not have AI drafting access.", 403);
  if (!proof) return problem("Sign the work brief to request a draft.", 401);
  const auth = verifyWalletProof({
    address, proof, missing: "Sign the work brief to request a draft.",
    message: (issuedAt) => draftAuthMessage(address, brief, issuedAt),
  });
  if (!auth.ok) return problem(auth.reason, auth.status);
  const issued = Date.parse(proof.issuedAt);
  const now = Date.now();
  const last = lastRequest.get(address);
  if (last && issued <= last.issued) return problem("This draft request has already been used. Sign a fresh request.", 409);
  if (last && now - last.received < COOLDOWN_MS) return problem("Wait 30 seconds between draft requests.", 429);
  lastRequest.set(address, { received: now, issued });

  try {
    return NextResponse.json(await draftEvidenceRubric(brief));
  } catch {
    return problem("Gemini could not return a usable draft. Edit the clauses by hand or try again later.", 502);
  }
}
