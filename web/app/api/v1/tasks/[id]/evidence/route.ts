import { NextResponse } from "next/server";
import { GET as readTask } from "@/app/api/tasks/[id]/route";
import { solanaCluster, explorerTxUrl } from "@/lib/env";
import { duplicateArtifacts, isEvidenceRubric, parseEvidence } from "@/lib/evidence";
import type { EvidenceRecord } from "@/lib/evidence-client";
import { refundWasRuling } from "@/lib/outcome";
import { boundEvidenceCourt } from "@/lib/evidence-court";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const response = await readTask(request, context);
  if (!response.ok) return response;
  const { task } = await response.json();
  if (!isEvidenceRubric(task.clauses)) return NextResponse.json({ error: "Evidence task not found." }, { status: 404 });
  const terminalRuling = task.state === "SETTLED" || (task.state === "REFUNDED" && refundWasRuling(task.verdictJson));
  const evidence = task.verdictJson?.evidence ?? null;
  const packet = typeof task.submissionContent === "string" ? parseEvidence(task.submissionContent) : null;
  const record: EvidenceRecord = {
    version: 1,
    cluster: solanaCluster(),
    taskId: task.id,
    state: task.state,
    rubric: { title: task.title, clauses: task.clauses },
    rubricHash: task.rubricHash,
    submissionHash: task.submissionHash,
    ...(task.verdictJson?.dispute ? { reviewedSubmissionHash: task.verdictJson.dispute.reviewedSubmissionHash } : {}),
    review: { required: !terminalRuling && task.state !== "REFUNDED", heldReason: task.heldReason },
    evidence,
    ...(packet?.ok ? { duplicateArtifacts: duplicateArtifacts(packet.packet.artifacts) } : {}),
    court: boundEvidenceCourt(task.verdictJson, evidence),
    receipt: terminalRuling && evidence && task.txSettle && task.verdictReasoningHash ? {
      reasoningHash: task.verdictReasoningHash,
      signature: task.txSettle,
      explorerUrl: explorerTxUrl(task.txSettle),
      verdict: task.verdictJson,
    } : null,
  };
  return NextResponse.json(record);
}
