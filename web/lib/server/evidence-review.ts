import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { sha256 } from "@noble/hashes/sha2.js";
import { prisma } from "@/lib/db";
import { decodeArtifact, inspectEvidence, parseEvidence, parseExtendedCheck, usesExtendedEvidence } from "@/lib/evidence";
import { boundEvidenceCourt, runEvidenceCourt } from "@/lib/evidence-court";
import { configuredCourtModels } from "@/lib/evidence-court-gemini";
import { normalizeText, toHex } from "@/lib/hash";
import { runVerdict } from "@/lib/verifier";
import { inspectExtendedEvidence } from "./evidence-sources";
import type { Ready } from "./judging";

export function evidenceReceipt({ task, onChain }: Ready) {
  return {
    version: 1 as const,
    submissionHash: onChain.submissionHashHex,
    findings: inspectEvidence(task.clauses, task.submissionContent as string),
  };
}

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const receiptV2 = z.object({
  version: z.literal(2),
  rubricHash: digest,
  submissionHash: digest,
  findings: z.array(z.object({
    index: z.number().int().nonnegative(),
    file: z.string().nullable(),
    kind: z.enum(["csv", "sha256", "invalid", "pdf", "github", "png", "web"]),
    passed: z.boolean().nullable(),
    method: z.enum(["measured", "extracted"]),
    reason: z.string(),
    expected: z.string(),
    observed: z.string(),
    sha256: digest.optional(),
    bytes: z.number().int().optional(),
    rows: z.number().int().optional(),
    missingColumns: z.array(z.string()).optional(),
    page: z.number().int().optional(),
    excerpt: z.string().optional(),
    source: z.object({
      url: z.string(), commit: z.string().optional(), path: z.string().optional(), retrievedAt: z.string().optional(), sha256: digest.optional(),
    }).strict().optional(),
  }).strict()),
}).strict();

export type EvidenceReceiptV2 = z.infer<typeof receiptV2>;

export function boundEvidenceReceipt({ task, onChain }: Ready): EvidenceReceiptV2 | null {
  const report = task.verdictJson as { evidence?: unknown } | null;
  const parsed = receiptV2.safeParse(report?.evidence);
  if (!parsed.success || parsed.data.rubricHash !== onChain.rubricHashHex ||
      parsed.data.submissionHash !== onChain.submissionHashHex) return null;
  const clauses = task.clauses.map(normalizeText).filter(Boolean);
  const typedIndexes = clauses.flatMap((clause, index) =>
    clause.toLowerCase().startsWith("[evidence:") ? [index] : []);
  if (typedIndexes.length !== parsed.data.findings.length ||
      !typedIndexes.every((index, position) => parsed.data.findings[position].index === index)) return null;
  // Legacy deterministic clauses are cheap to recheck, even on a mixed rubric.
  for (const observed of inspectEvidence(task.clauses, task.submissionContent as string)) {
    const finding = parsed.data.findings.find(({ index }) => index === observed.index);
    if (finding?.passed !== observed.passed || finding.sha256 !== observed.sha256) return null;
  }
  const packet = parseEvidence(task.submissionContent as string);
  for (const finding of parsed.data.findings) {
    const check = parseExtendedCheck(clauses[finding.index]);
    if (!check) continue;
    if (check.kind !== finding.kind || check.file !== finding.file) return null;
    const artifact = packet.ok ? packet.packet.artifacts.find(({ name }) => name === check.file) : undefined;
    const bytes = artifact && decodeArtifact(artifact);
    const sha = bytes && toHex(sha256(bytes));
    if (finding.sha256 !== sha || finding.bytes !== bytes?.length) return null;
    if (!artifact && finding.passed !== false) return null;
    if (check.kind === "pdf" && finding.expected !== check.text) return null;
    if (check.kind === "png" && finding.expected !== `${check.width} × ${check.height} px`) return null;
    if (check.kind === "web") {
      if (finding.expected !== check.title || finding.source?.url !== check.url) return null;
      if (finding.source.sha256 && (!finding.source.retrievedAt || !bytes || finding.passed !== (finding.observed === check.title))) return null;
      if (!finding.source.sha256 && finding.passed === true) return null;
    }
    if (check.kind === "github") {
      const { source } = finding;
      if (source?.commit !== check.commit || source.path !== check.path) return null;
      if (source.sha256 && ((sha === source.sha256) !== finding.passed || finding.expected !== source.sha256)) return null;
      if (!source.sha256 && artifact && finding.passed !== null) return null;
    }
  }
  return parsed.data;
}

const heldReason = "Evidence tasks require a signed reviewer decision before the escrow can settle.";
const activeChecks = new Map<string, ReturnType<typeof holdExtendedEvidence>>();

async function holdExtendedEvidence(ready: Ready) {
  const { task } = ready;
  // Freeze the observations so later provider behavior cannot change a signed receipt.
  const saved = boundEvidenceReceipt(ready);
  if (task.state === "HELD" && saved) return { outcome: "needs_manual_review", evidence: saved, court: boundEvidenceCourt(task.verdictJson, saved), heldReason };
  const submissionHash = ready.onChain.submissionHashHex;
  if (!submissionHash) throw new Error("A checked evidence task must have a sealed submission hash.");
  const evidence: EvidenceReceiptV2 = {
    version: 2,
    rubricHash: ready.onChain.rubricHashHex,
    submissionHash,
    findings: await inspectExtendedEvidence(task.clauses, task.submissionContent as string),
  };
  const report = { outcome: "needs_manual_review", evidence };
  const claim = await prisma.task.updateMany({
    where: { id: task.id, state: { in: ["OPEN", "SUBMITTED"] } },
    data: { state: "HELD", heldReason, verdictJson: report as Prisma.InputJsonValue },
  });
  if (claim.count) {
    const models = configuredCourtModels();
    const packet = parseEvidence(task.submissionContent as string);
    if (!models || !packet.ok) return { ...report, heldReason };
    const court = await runEvidenceCourt({ ...evidence, observations: evidence.findings, clauses: task.clauses, notes: packet.packet.notes }, models);
    if (!court) return { ...report, heldReason };
    const withCourt = { ...report, court };
    // Only the winning observer starts the models. A reviewer may settle while they respond.
    await prisma.task.updateMany({ where: { id: task.id, state: "HELD" }, data: { verdictJson: withCourt as Prisma.InputJsonValue } });
    return { ...withCourt, heldReason };
  }
  // If a separate process completed first, expose only the receipt it saved.
  const current = await prisma.task.findUnique({ where: { id: task.id } });
  const published = current?.state === "HELD" ? boundEvidenceReceipt({ ...ready, task: current }) : null;
  return { outcome: "needs_manual_review", evidence: published, court: boundEvidenceCourt(current?.verdictJson, published), heldReason };
}

export async function holdEvidenceTask(ready: Ready) {
  const { task } = ready;
  if (usesExtendedEvidence(task.clauses)) {
    const active = activeChecks.get(task.id);
    if (active) return active;
    const pending = holdExtendedEvidence(ready).finally(() => activeChecks.delete(task.id));
    activeChecks.set(task.id, pending);
    return pending;
  }
  const evidence = evidenceReceipt(ready);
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
