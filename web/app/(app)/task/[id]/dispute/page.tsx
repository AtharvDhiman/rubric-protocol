import Link from "next/link";
import { prisma } from "@/lib/db";
import { DEMO_MODE } from "@/lib/demo";
import { isEvidenceRubric } from "@/lib/evidence";
import { DisputePanel } from "./DisputePanel";

export const dynamic = "force-dynamic";

export default async function DisputePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const enabled = !DEMO_MODE && process.env.NEXT_PUBLIC_RUBRIC_DISPUTES === "1";
  const found = enabled ? await prisma.task.findUnique({ where: { id }, select: { title: true, clauses: true, state: true } }).catch(() => null) : null;
  const task = found?.state !== "PENDING" ? found : null;
  return (
    <article style={{ maxWidth: 780, margin: "40px auto", padding: "0 16px", overflowWrap: "anywhere" }}>
      <p><Link href={`/task/${encodeURIComponent(id)}`} className="btn btn-text">Back to task</Link></p>
      <h1 className="page-title">Dispute review</h1>
      {task ? <><p>{task.title}</p><DisputePanel taskId={id} clauses={task.clauses} evidenceMode={isEvidenceRubric(task.clauses)} /></>
        : <p>Dispute review is unavailable for this record.</p>}
    </article>
  );
}
