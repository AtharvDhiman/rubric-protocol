import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { inspectEvidence, parseEvidence } from "@/lib/evidence";
import { normalizeText } from "@/lib/hash";
import { runVerdict } from "@/lib/verifier";
import type { Ready } from "./judging";

export function evidenceReceipt({ task, onChain }: Ready) {
  return {
    version: 1,
    submissionHash: onChain.submissionHashHex,
    findings: inspectEvidence(task.clauses, task.submissionContent as string),
  };
}

export async function holdEvidenceTask(ready: Ready) {
  const { task } = ready;
  const evidence = evidenceReceipt(ready);
  const heldReason = "Evidence tasks require a signed reviewer decision before the escrow can settle.";
  const report = { outcome: "needs_manual_review", evidence };
  const claim = await prisma.task.updateMany({
    where: { id: task.id, state: { in: ["OPEN", "SUBMITTED"] } },
    data: { state: "HELD", heldReason, verdictJson: report as Prisma.InputJsonValue },
  });
  if (!claim.count) return { ...report, heldReason };

  const packet = parseEvidence(task.submissionContent as string);
  const manual = task.clauses.map(normalizeText).filter(Boolean)
    .map((clause, index) => ({ clause, index }))
    .filter(({ index }) => !evidence.findings.some((finding) => finding.index === index));
  if (process.env.RUBRIC_EVIDENCE_AI !== "1" || !process.env.GEMINI_API_KEY ||
      !packet.ok || !packet.packet.notes || !manual.length) {
    return { ...report, heldReason };
  }

  // The hold already exists. An unavailable model cannot prevent a human ruling,
  // and the compare-and-set below cannot overwrite a terminal decision.
  const result = await runVerdict(
    { title: task.title, clauses: manual.map(({ clause }) => clause) },
    { content: packet.packet.notes, workerAddress: task.workerAddress as string },
    {
      provider: "gemini",
      fallbackModel: null,
      resilience: { budgetMs: 45_000, attemptsPerRoute: 1 },
    },
  );
  if (result.outcome === "needs_manual_review") return { ...report, heldReason };

  const withAdvice = {
    ...report,
    evidence: {
      ...evidence,
      advisory: {
        model: result.model,
        clauses: result.clauses.map((clause) => ({ ...clause, index: manual[clause.index].index })),
      },
    },
  };
  await prisma.task.updateMany({
    where: { id: task.id, state: "HELD" },
    data: { verdictJson: withAdvice as Prisma.InputJsonValue },
  });
  return { ...withAdvice, heldReason };
}
