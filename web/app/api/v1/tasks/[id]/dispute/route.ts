import { NextResponse } from "next/server";
import type { Prisma, Task } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { DEMO_MODE } from "@/lib/demo";
import { disputeActionMessage } from "@/lib/disputes";
import { isEvidenceRubric, parseEvidence } from "@/lib/evidence";
import { fromHex, hashRubricHex, hashSubmissionHex, hashVerdictHex } from "@/lib/hash";
import { buildReviewedVerdict, decisionApproves, decisionHash, validateDecision } from "@/lib/review";
import { evidenceNetworkFailure } from "@/lib/server/evidence-network";
import { inspectExtendedEvidence } from "@/lib/server/evidence-sources";
import { publication, readDispute, recoverDisputeSignature, storePublication } from "@/lib/server/disputes";
import { sendVerdict, serverConnection } from "@/lib/server/program";
import { readRequestJson } from "@/lib/server/request-json";
import { verifyReviewProof, verifyWalletProof } from "@/lib/server/review-auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const problem = (error: string, status: number) => NextResponse.json({ error }, { status });
const proof = z.object({ signature: z.string().min(64).max(88), issuedAt: z.string().max(30) }).strict();
const signed = { address: z.string().max(44), proof };
const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("stage_revision"), ...signed, content: z.string().min(1).max(20_000) }).strict(),
  z.object({ action: z.literal("inspect"), ...signed }).strict(),
  z.object({ action: z.literal("stage_decision"), ...signed, decision: z.unknown(), evidenceHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  z.object({ action: z.literal("settle") }).strict(),
]);
type Context = { params: Promise<{ id: string }> };
type Read = NonNullable<Awaited<ReturnType<typeof readDispute>>>;

const enabled = () => !DEMO_MODE && process.env.NEXT_PUBLIC_RUBRIC_DISPUTES === "1";

async function taskFor(context: Context) {
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
  const task = await prisma.task.findUnique({ where: { id } });
  return task?.state === "PENDING" ? null : task;
}

export async function GET(_request: Request, context: Context) {
  if (!enabled()) return problem("Dispute review is unavailable on this deployment.", 404);
  try {
    const network = await evidenceNetworkFailure();
    if (network) return NextResponse.json(network.body, { status: network.status });
    const task = await taskFor(context);
    const status = task && await readDispute(task);
    return status ? NextResponse.json({ ...status.record, genesis: await serverConnection().getGenesisHash() })
      : problem("No eligible submitted task or dispute policy found.", 404);
  } catch {
    return problem("The dispute status could not be read. Try again shortly.", 503);
  }
}

export async function POST(request: Request, context: Context) {
  if (!enabled()) return problem("Dispute review is unavailable on this deployment.", 404);
  const parsed = actions.safeParse(await readRequestJson(request, 48_000));
  if (!parsed.success) return problem("Invalid dispute request.", 400);
  const input = parsed.data;
  const network = await evidenceNetworkFailure();
  if (network) return NextResponse.json(network.body, { status: network.status });

  try {
    const task = await taskFor(context);
    const status = task && await readDispute(task);
    const dispute = status?.record.dispute;
    if (!task || !status || !dispute) return problem("The task has no on-chain dispute.", 404);
    const { chain, record } = status;
    if (hashRubricHex(task) !== chain.rubricHashHex || task.workerAddress !== record.worker || task.mint !== chain.mint.toBase58()) {
      return problem("The task record disagrees with the sealed rubric, worker or mint.", 409);
    }
    if (input.action === "settle") return await settle(task, status);
    if (record.state !== "disputed" || dispute.decision) return problem("This dispute no longer accepts new material.", 409);

    if (input.action === "stage_revision") {
      if (input.address !== record.worker) return problem("Only the recorded worker can stage a revision.", 403);
      if (dispute.revisionHash) return problem("The worker has already committed a revision.", 409);
      const content = input.content.trim();
      if (!content || (isEvidenceRubric(task.clauses) ? !parseEvidence(content).ok : content.length > 4_000)) {
        return problem("Submit a valid evidence packet or a text revision within the task's upload limits.", 400);
      }
      const hash = hashSubmissionHex(content);
      if (hash === dispute.originalHash) return problem("The revision must differ from the original.", 409);
      const auth = verifyWalletProof({ address: input.address, proof: input.proof, missing: "Sign the revision request.",
        message: (issuedAt) => disputeActionMessage("stage revision", input.address, record.address, hash, issuedAt) });
      if (!auth.ok) return problem(auth.reason, auth.status);
      await storePublication(task.id, "revision", hash, content);
      return NextResponse.json({ submissionHash: hash });
    }

    if (input.address !== record.reviewer || [record.creator, record.worker].includes(input.address)) {
      return problem("Use the independent reviewer wallet appointed on-chain.", 403);
    }
    const content = dispute.revisionHash ? record.revisionContent : task.submissionContent;
    if (!content || hashSubmissionHex(content) !== record.submissionHash) return problem("The committed submission is unavailable or mismatched.", 409);

    if (input.action === "inspect") {
      const auth = verifyWalletProof({ address: input.address, proof: input.proof, missing: "Sign the inspection request.",
        message: (issuedAt) => disputeActionMessage("inspect evidence", input.address, record.address, record.submissionHash, issuedAt) });
      if (!auth.ok) return problem(auth.reason, auth.status);
      if (record.observation) return NextResponse.json({ observation: record.observation });
      const observation = { version: 2, rubricHash: chain.rubricHashHex, submissionHash: record.submissionHash,
        findings: await inspectExtendedEvidence(task.clauses, content) } as const;
      return NextResponse.json({ observation: await storePublication(task.id, "evidence", record.submissionHash, observation as Prisma.InputJsonValue) });
    }

    const validated = validateDecision(input.decision, task.clauses.length);
    if (!validated.ok) return problem(validated.error, 400);
    const ruling = validated.value;
    const signedHash = decisionHash(ruling, input.evidenceHash);
    const auth = verifyReviewProof({ taskId: task.id, reviewerAddress: input.address, decisionHash: signedHash, proof: input.proof });
    if (!auth.ok) return problem(auth.reason, auth.status);
    const observation = record.observation;
    if (!observation || observation.rubricHash !== chain.rubricHashHex || observation.submissionHash !== record.submissionHash ||
        hashVerdictHex(observation) !== input.evidenceHash) return problem("Inspect the current submission and sign its exact evidence receipt.", 409);
    const conflict = observation.findings.find((finding) => finding.passed !== null && ruling.clauses[finding.index]?.passed !== finding.passed);
    if (conflict) return problem(`Clause ${conflict.index + 1} must match its deterministic result.`, 400);
    const outcome = decisionApproves(ruling) ? "approved" : "rejected";
    const verdict = {
      ...buildReviewedVerdict({ decision: ruling, outcome, reviewerAddress: input.address, rubricTitle: task.title, clauseCount: task.clauses.length }),
      evidence: observation,
      dispute: { address: record.address, originalHash: dispute.originalHash, reviewedSubmissionHash: record.submissionHash },
      reviewProof: { ...input.proof, decisionHash: signedHash, evidenceHash: input.evidenceHash },
    };
    const hash = hashVerdictHex(verdict);
    await storePublication(task.id, "ruling", hash, verdict as unknown as Prisma.InputJsonValue);
    return NextResponse.json({ reasoningHash: hash, approved: verdict.approved, submissionHash: record.submissionHash });
  } catch {
    return problem("The dispute service is temporarily unavailable. Check the task and retry.", 503);
  }
}

async function settle(task: Task, { chain, record }: Read) {
  const decision = record.dispute?.decision;
  if (!decision) return problem("An on-chain reviewer decision is required.", 409);
  const verdict = await publication(task.id, "ruling", decision.reasoningHash);
  if (!verdict || hashVerdictHex(verdict) !== decision.reasoningHash || typeof verdict !== "object" || Array.isArray(verdict) || verdict.approved !== decision.approved) {
    return problem("The signed decision has no matching public verdict.", 409);
  }
  let signature: string | null;
  if (chain.state === "disputed") {
    try {
      signature = await sendVerdict({ creator: chain.creator, taskId: chain.taskId, worker: chain.worker!, mint: chain.mint,
        approved: decision.approved, confidence: 100, reasoningHash: fromHex(decision.reasoningHash), dispute: true });
    } catch {
      return problem("Settlement confirmation is pending or was refused. Reload the status before retrying.", 503);
    }
  } else {
    if (chain.reasoningHashHex !== decision.reasoningHash) return problem("The chain did not settle this decision.", 409);
    signature = task.verdictReasoningHash === decision.reasoningHash ? task.txSettle : null;
    signature ??= await recoverDisputeSignature(chain.address, decision.reasoningHash);
    if (!signature) return problem("The settlement is on-chain. Its transaction is not indexed yet.", 503);
  }
  const state = decision.approved ? "SETTLED" : "REFUNDED";
  await prisma.task.update({ where: { id: task.id }, data: {
    state, txSettle: signature, verdictReasoningHash: decision.reasoningHash,
    verdictJson: verdict as Prisma.InputJsonValue, confidence: 100, heldReason: null, decidedAt: new Date(decision.decidedAt * 1000),
  } });
  return NextResponse.json({ state, signature, reasoningHash: decision.reasoningHash });
}
