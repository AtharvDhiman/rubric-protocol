/**
 * /task/[id] — the verdict sheet.
 *
 * The screen the whole product is for: the sealed clauses on the left, what was
 * delivered and how it was judged on the right, and a receipt at the bottom.
 * Everything a person might want to check themselves — the PDA, the clause
 * hash, the transaction signature — is in Martian Mono and copyable.
 */

import Link from "next/link";
import { prisma } from "@/lib/db";
import { DEMO_MODE, demoTaskById, isSampleTask } from "@/lib/demo";
import { confidenceThreshold } from "@/lib/verifier";
import { ClauseList } from "@/components/ClauseList";
import { MetaRow } from "@/components/MetaRow";
import { Stamp } from "@/components/Stamp";
import { CopyButton } from "@/components/CopyButton";
import { isEvidenceRubric, parseEvidence, usesExtendedEvidence, type EvidenceFinding } from "@/lib/evidence";
import { hashVerdictHex } from "@/lib/hash";
import type { EvidenceReceiptV2 } from "@/lib/server/evidence-review";
import { boundEvidenceCourt } from "@/lib/evidence-court";
import { readDispute } from "@/lib/server/disputes";
import { EvidenceFiles } from "./EvidenceFiles";
import { CheckEvidenceButton } from "./CheckEvidenceButton";
import { SubmitWorkPanel } from "./SubmitWorkPanel";
import { ReclaimPanel } from "./ReclaimPanel";
import { ReviewPanel } from "./ReviewPanel";
import { reviewerOfModel } from "@/lib/review";
import { Oracle, type OracleState } from "@/components/rig/Oracle";
import { InspectionTable } from "@/components/InspectionTable";
import { SolveBlock } from "@/components/SolveBlock";
import { explorerTxUrl, solanaCluster } from "@/lib/env";
import { formatRecordNumber } from "@/lib/task-id";
import { holdDetail, isOperationalHold } from "@/lib/holds";
import { holdCopy, reclaimOpensAt } from "@/lib/held-copy";
import { refundWasRuling } from "@/lib/outcome";
import { hideSampleOnMainnet } from "@/lib/sample-data";
import {
  formatUsdc,

  taskPdaSafe,
  truncateAddress,
  truncateHash,
} from "@/lib/task-view";

export const dynamic = "force-dynamic";

/**
 * Module scope on purpose: reading the clock inside a component body is flagged
 * as impure, and this is a server component where the value is resolved once
 * per request anyway.
 */
function windowHasClosed(deadline: Date): boolean {
  return deadline.getTime() <= Date.now();
}

/**
 * When the program will actually accept a reclaim. Mirrored here only so the
 * screen does not offer a button the chain would reject - the on-chain check is
 * the one that counts.
 *
 * An OPEN task with nothing submitted opens up as soon as the window closes. A
 * SUBMITTED one waits a further seven days, so a poster cannot watch good work
 * land and grab the bounty back before the judge has ruled. Module scope for
 * the same reason as `windowHasClosed`: reading the clock in a component body
 * is flagged impure, and this resolves once per request.
 */
function graceHasElapsed(deadline: Date): boolean {
  // The grace period lives in lib/held-copy.ts, where a test pins it to the
  // program's VERDICT_GRACE_SECONDS.
  return Date.now() > reclaimOpensAt(deadline).getTime();
}

function currentTime(): Date {
  return new Date();
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(date)
    .toUpperCase();
}

function formatDateTime(date: Date): string {
  const d = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
  const t = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
  return `${d}, ${t} UTC`;
}

export default async function TaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let task = null;
  let dbReachable = true;
  try {
    // With no database configured, serve the sample record instead of erroring.
    task = DEMO_MODE
      ? demoTaskById(id)
      : // On mainnet a sample row does not exist: "no such matter", as if never seeded.
        hideSampleOnMainnet(await prisma.task.findUnique({ where: { id } }));
  } catch (error) {
    console.error("[task page] database unreachable:", error);
    dbReachable = false;
  }

  if (!dbReachable) {
    return (
      <Empty
        heading="The record store is unavailable"
        body="The chain is unaffected — no task state or escrow depends on this database. Try again shortly."
      />
    );
  }

  if (!task || task.state === "PENDING") {
    return (
      <Empty
        heading="No such matter"
        body="This record does not exist, or its funding transaction never confirmed."
      />
    );
  }

  const evidenceMode = isEvidenceRubric(task.clauses);
  const disputesEnabled = process.env.NEXT_PUBLIC_RUBRIC_DISPUTES === "1" && !isSampleTask(task.id) && Boolean(task.workerAddress);
  const disputeActive = disputesEnabled && (task.state === "SUBMITTED" || task.state === "HELD") &&
    (await readDispute(task).catch(() => null))?.record.state === "disputed";
  const bountyUnit = evidenceMode ? (solanaCluster() === "localnet" ? "Local validator test tokens" : "Devnet test tokens") : "USDC";
  const parsedEvidence = evidenceMode && task.submissionContent ? parseEvidence(task.submissionContent) : null;
  const packet = parsedEvidence?.ok ? parsedEvidence.packet : null;
  const recordNumber = formatRecordNumber(task.onchainTaskId);
  const verdict = task.verdictJson as null | {
    approved: boolean;
    confidence: number;
    summary: string;
    /** The AI's model id, or `human:<address>` for a ruling by a reviewer. */
    model?: string;
    evidence?: EvidenceReceiptV2 | {
      version?: 1;
      submissionHash: string;
      findings: EvidenceFinding[];
      advisory?: { model: string; clauses: Array<{ index: number; passed: boolean; reason: string }> };
    };
    clauses: Array<{ index: number; passed: boolean; reason: string }>;
  };
  const receipt = verdict?.evidence;
  const receiptHash = receipt?.version === 2 ? hashVerdictHex(receipt) : undefined;
  const advisory = receipt?.version !== 2 ? receipt?.advisory : undefined;
  const court = receipt?.version === 2 ? boundEvidenceCourt(task.verdictJson, receipt) : undefined;

  const pda = taskPdaSafe(task.creatorAddress, task.onchainTaskId);
  const settled = task.state === "SETTLED";
  const refunded = task.state === "REFUNDED";
  const held = task.state === "HELD";
  const decided = settled || refunded;
  // REFUNDED does not mean REJECTED. A poster who reclaims an undecided task is
  // refunded too, and the old verdict stays on the row (a held task keeps its
  // not-approved one). Nobody ruled against the work, so it must not be stamped,
  // animated or worded as though someone had. (lib/outcome.ts)
  const reclaimedNoRuling = refunded && !refundWasRuling(task.verdictJson);
  const windowClosed = windowHasClosed(task.deadline);

  // What a held task says. Computed for every task and used only when held.
  const copy = holdCopy({
    operational: isOperationalHold(task.heldReason),
    reclaimAt: reclaimOpensAt(task.deadline),
    now: currentTime(),
    formatDate,
  });

  const awaitingVerdict = task.state === "SUBMITTED" || task.state === "HELD";
  const reclaimable =
    !decided &&
    (awaitingVerdict
      ? graceHasElapsed(task.deadline)
      : task.state === "OPEN" && windowClosed);

  return (
    <article>
      {/* ---------------- HEADER ---------------- */}
      {isSampleTask(task.id) && (
        <div
          role="status"
          style={{
            border: "1px solid var(--warning)",
            borderRadius: 2,
            padding: "12px 16px",
            marginBottom: 20,
          }}
        >
          <span className="label" style={{ color: "var(--warning)" }}>
            SEEDED EXAMPLE · this record was not sealed on-chain, no escrow
            exists, and the signatures below are placeholders
          </span>
        </div>
      )}

      <p className="label label-11" style={{ margin: 0 }}>
        MATTER Nº {recordNumber} · {task.category.toUpperCase()} · OPENED{" "}
        {formatDate(task.createdAt)}
      </p>

<h1 className="page-title" style={{ margin: "12px 0 0" }}>
        {task.title}
      </h1>

      <div
        style={{
          display: "flex",
          gap: 24,
          flexWrap: "wrap",
          margin: "16px 0 24px",
        }}
      >
        <span className="label">
          POSTED BY{" "}
          <span className="data" style={{ color: "var(--text)" }}>
            {truncateAddress(task.creatorAddress)}
          </span>
        </span>
        <span className="label">
          ESCROW{" "}
          <span className="data" style={{ color: "var(--text)" }}>
            {formatUsdc(task.bountyAmount)} {bountyUnit}
          </span>
        </span>
        <span className="label">
          {decided && !reclaimedNoRuling && task.decidedAt && task.submittedAt
            ? `VERDICT IN ${Math.max(
                1,
                Math.round(
                  (task.decidedAt.getTime() - task.submittedAt.getTime()) / 1000
                )
              )}s`
            : `WINDOW CLOSES ${formatDate(task.deadline)}`}
        </span>
      </div>

      <hr className="rule" />

      {/* ---------------- TWO COLUMNS ---------------- */}
      <div
        className="app-two-col"
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 40,
          marginTop: 32,
          alignItems: "start",
        }}
      >
        {/* ---- LEFT: the sealed rubric ---- */}
        <section>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              marginBottom: 8,
            }}
          >
            <h2 className="label label-accent" style={{ fontSize: 10 }}>
              SEALED CLAUSES
            </h2>
            <Stamp variant="sealed" small />
          </div>

          <ClauseList clauses={task.clauses} listId="sealed-clauses" />

          <dl
            style={{
              margin: "32px 0 0",
              display: "grid",
              gridTemplateColumns: "auto 1fr",
              gap: "10px 24px",
              fontFamily: "var(--font-mono)",
              fontSize: 12,
            }}
          >
            <dt style={{ color: "var(--text-muted)" }}>PDA</dt>
            <dd style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}>
              <span>{pda ? truncateAddress(pda, 6, 4) : "—"}</span>
              {pda && <CopyButton value={pda} />}
            </dd>

            <dt style={{ color: "var(--text-muted)" }}>CLAUSE HASH</dt>
            <dd style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}>
              <span>{truncateHash(task.rubricHash)}</span>
              <CopyButton value={task.rubricHash} />
            </dd>

            <dt style={{ color: "var(--text-muted)" }}>SEALED</dt>
            <dd style={{ margin: 0 }}>{formatDateTime(task.createdAt)}</dd>

            {task.txCreate && (
              <>
                <dt style={{ color: "var(--text-muted)" }}>FUNDING TX</dt>
                <dd style={{ margin: 0 }}>
                  <a
                    className="tx-link"
                    href={explorerTxUrl(task.txCreate)}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "var(--accent)" }}
                  >
                    {truncateAddress(task.txCreate, 6, 6)}
                  </a>
                </dd>
              </>
            )}
          </dl>

          <p style={{ fontSize: 14, color: "var(--text-2)", marginTop: 24 }}>
            These clauses cannot be edited after sealing — not by the poster, not
            by the protocol.
          </p>
        </section>

        {/* ---- RIGHT: submission and verdict ---- */}
        <section
          style={{
            borderLeft: "1px solid var(--border)",
            paddingLeft: 40,
          }}
        >
          <h2 className="label" style={{ fontSize: 10, marginBottom: 12 }}>
            SUBMISSION
          </h2>

          {task.submissionContent && !(evidenceMode && task.state === "OPEN") ? (
            <div
              style={{
                border: "1px solid var(--hairline)",
                borderRadius: 2,
                padding: "16px 20px",
                background: "var(--raised)",
              }}
            >
              <div className="data" style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {task.workerAddress
                  ? truncateAddress(task.workerAddress)
                  : "unclaimed"}
              </div>
              <p
                style={{
                  fontSize: 15,
                  margin: "10px 0 12px",
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.6,
                }}
              >
                {evidenceMode ? (packet?.notes || "No public notes.") : (
                  task.submissionContent.length > 900 ? `${task.submissionContent.slice(0, 900)}…` : task.submissionContent
                )}
              </p>
              {packet && <EvidenceFiles files={packet.artifacts} />}
              {task.submissionHash && (
                <div className="data" style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {truncateHash(task.submissionHash)}
                </div>
              )}
            </div>
          ) : (
            <SubmitWorkPanel
              taskId={task.id}
              closed={windowClosed}
              evidenceMode={evidenceMode}
              stagedNotes={packet?.notes}
              stagedFiles={packet?.artifacts}
            />
          )}

          {/* The poster's escape hatch. Renders nothing unless the connected
              wallet is the one that posted this task. */}
          <ReclaimPanel
            taskId={task.id}
            creatorAddress={task.creatorAddress}
            reclaimable={reclaimable}
            awaitingVerdict={awaitingVerdict}
          />

          {receipt && (
            <section aria-label="Clause evidence" style={{ marginTop: 28 }}>
              <h2 className="label">CLAUSE EVIDENCE</h2>
              {receipt.version === 2 && (
                <dl style={{ overflowWrap: "anywhere" }}>
                  <dt>Sealed rubric SHA-256</dt><dd><code>{receipt.rubricHash}</code></dd>
                  <dt>Sealed submission SHA-256</dt><dd><code>{receipt.submissionHash}</code></dd>
                  <dt>Evidence receipt SHA-256</dt><dd><code>{receiptHash}</code></dd>
                </dl>
              )}
              <ul>
                {receipt.findings.map((finding) => (
                  <li key={finding.index} style={{ marginBlock: 12, overflowWrap: "anywhere" }}>
                    <strong>Clause {finding.index + 1} · {finding.passed === null ? "Manual review" : finding.passed ? "Pass" : "Fail"}</strong>
                    <div>{finding.file} · {finding.reason}</div>
                    {"method" in finding && (
                      <>
                        <dl>
                          <dt>Expected</dt><dd>{finding.expected}</dd>
                          <dt>Observed ({finding.method})</dt><dd>{finding.observed}</dd>
                          {finding.page != null && <><dt>Page {finding.page} excerpt</dt><dd><q>{finding.excerpt}</q></dd></>}
                        </dl>
                        {finding.source && (
                          <p>
                            <a href={finding.source.url} target="_blank" rel="noreferrer">
                              {finding.source.path ? `${finding.source.path} at pinned commit` : finding.source.url}
                            </a>{" "}
                            {finding.source.commit && <code>{finding.source.commit}</code>}
                            {finding.source.retrievedAt && <> · Retrieved <time dateTime={finding.source.retrievedAt}>{finding.source.retrievedAt}</time></>}
                          </p>
                        )}
                      </>
                    )}
                    {finding.sha256 && (
                      <div style={{ overflowWrap: "anywhere" }}>
                        {finding.bytes} bytes · SHA-256 <code>{finding.sha256}</code>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {advisory && (
                <details>
                  <summary>AI suggestions from public notes ({advisory.model})</summary>
                  <ul>
                    {advisory.clauses.map((clause) => (
                      <li key={clause.index}>
                        Clause {clause.index + 1} · {clause.passed ? "Suggested pass" : "Suggested fail"} · {clause.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {court && (
                <details>
                  <summary>AI Court suggestions for human review</summary>
                  <p>Evidence collection used local Rubric extracts. {court.sameModel ? "Both roles used the same model in independent calls." : "The two roles used different models."}</p>
                  <ul>
                    {court.clauses.map(({ index, status }) => (
                      <li key={index}>Clause {index + 1} · {status === "agreed" ? "Roles agree" : status === "missing" ? "Insufficient evidence" : status === "disagreement" ? "Roles disagree" : "No valid model findings"}</li>
                    ))}
                  </ul>
                  {[{ label: "Assessor", role: court.assessor }, { label: "Independent checker", role: court.checker }].map(({ label, role }) => (
                    <div key={label}>
                      <p>{label} · {role.model} · {role.elapsedMs} ms · {role.status}</p>
                      <ul>{role.findings.map(({ index, result, rationale, citations }) => (
                        <li key={index}>Clause {index + 1} · {result} · {rationale} {citations.length > 0 && `(${citations.join(", ")})`}</li>
                      ))}</ul>
                    </div>
                  ))}
                  <ul>{court.collection.sources.map(({ id, origin, location, text }) => (
                    <li key={id}><code>{id}</code> · {origin} · {location} · {text}</li>
                  ))}</ul>
                </details>
              )}
              <Link className="btn btn-text" href={`/api/v1/tasks/${task.id}/evidence`}>Open evidence record JSON</Link>
              {settled && task.workerAddress && <Link className="btn btn-text" href={`/portfolio/${task.workerAddress}`}>Worker’s verified portfolio</Link>}
            </section>
          )}

          {/* ---- The verdict ---- */}
          {disputesEnabled && (
            <p style={{ marginTop: 20 }}><Link href={`/task/${task.id}/dispute`} className="btn btn-text">
              {disputeActive ? "Settlement paused · Open dispute review" : "Dispute review and submission history"}
            </Link></p>
          )}
          {task.state === "SUBMITTED" && !disputeActive && (
            <div style={{ marginTop: 32 }}>
              <Stamp variant="inReview" />
              <p style={{ fontSize: 14, color: "var(--text-2)", marginTop: 16 }}>
                {evidenceMode
                  ? "Evidence checks are pending. A signed review is required to settle the escrow."
                  : "The judge is reading this submission against the sealed clauses. Nothing moves until it has ruled on every one of them."}
              </p>
              {evidenceMode && <CheckEvidenceButton taskId={task.id} />}
            </div>
          )}

          {held && !disputeActive && (
            <div style={{ marginTop: 32 }}>
              <Stamp variant="held" />
              {/* TWO kinds of hold, and they must not read alike.

                  A JUDGEMENT hold is a statement about the work: the judge could
                  not decide, or the evidence does not match what was sealed. An
                  OPERATIONAL hold is a statement about OUR infrastructure: the
                  judge could not be asked (out of quota, down) or settlement
                  could not land (e.g. the verifier's wallet was empty). Nothing
                  about the work was decided. Saying "the judge was not confident
                  enough" about the second tells a poster and a worker their work
                  was found wanting when it has not been ruled on at all - and
                  hides the cause from whoever could fix it. (lib/holds.ts)

                  The words themselves live in lib/held-copy.ts, where a test
                  enforces that they never promise a reviewer or a re-run that
                  nothing delivers. */}
              <p style={{ fontSize: 14, color: "var(--text-2)", marginTop: 16 }}>
                {evidenceMode ? "Escrow is locked pending a signed review." : <><strong>{copy.lead}</strong> {copy.detail}</>}
              </p>
              <p style={{ fontSize: 14, color: "var(--text-2)", marginTop: 8 }}>
                {copy.notRejected}
              </p>
              {task.heldReason && (
                <p
                  style={{
                    fontSize: 14,
                    color: "var(--warning)",
                    marginTop: 8,
                  }}
                >
                  {holdDetail(task.heldReason)}
                </p>
              )}
              <p style={{ fontSize: 14, color: "var(--text-2)", marginTop: 8 }}>
                {copy.next ? `${copy.next} ` : ""}
                {copy.deadline}
              </p>
              {/* Renders nothing unless the connected wallet is a reviewer. The
                  public copy above promises no reviewer, because whether one will
                  look is not something this page can know. */}
              {(!usesExtendedEvidence(task.clauses) || receiptHash) && (
                <ReviewPanel taskId={task.id} clauses={task.clauses} findings={receipt?.findings} evidenceHash={receiptHash} />
              )}
            </div>
          )}

          {reclaimedNoRuling && (
            <div style={{ marginTop: 32 }}>
              <Stamp variant="refunded" />
              <p style={{ fontSize: 14, color: "var(--text-2)", marginTop: 16 }}>
                <strong>No ruling is on record for this task.</strong> The escrow was
                returned to the poster, which happens when the poster reclaims an
                undecided task after the deadline and the grace period. That is not
                a rejection of the work.
              </p>
              <p className="label" style={{ marginTop: 20 }}>
                RETURNED TO POSTER · {formatUsdc(task.bountyAmount)} {bountyUnit}
              </p>
            </div>
          )}

          {verdict && !reclaimedNoRuling && (!evidenceMode || decided) && (
            <div style={{ marginTop: 32 }}>
              {/* The judge and its reading, as one statement.

                  The oracle is driven by the REAL verdict, not by a timer: a
                  settled matter resolves and turns steadily, a refund arrests
                  and stops dead, a held matter drifts and never arrives, and an
                  unjudged one never schedules a frame at all. The figures beside
                  it say the same thing in mono - which is the redundancy rule
                  the whole status system runs on, applied to the rig. */}
              {!evidenceMode && <div className="verdict-oracle">
                {/* Drawn on the PLATE, not in a dark viewport.

                    surface="plate" is not a background swap. The volume inks
                    are unusable on paper - --marker measures 1.26:1 on --page -
                    so a panel that merely lost its black would lose the object
                    with it. PLATE_INK remaps every ink at read time to its
                    light-ground equivalent, and each one clears 3:1 as a line
                    on --page: --accent 5.36, --text-faint 4.92, --hairline
                    3.14, --negative 5.25, --warning 6.69.

                    The cell keeps a 1px solid --border and no background of its
                    own, which is exactly SolveBlock's framing beside it - so
                    the pair reads as two windows onto one statement rather than
                    as a black tile next to an outlined one. */}
                <div className="oracle-cell">
                  <Oracle
                    surface="plate"
                    confidence={verdict.confidence}
                    threshold={confidenceThreshold()}
                    clauseCount={task.clauses.length}
                    passedCount={verdict.clauses.filter((c) => c.passed).length}
                    state={task.state as OracleState}
                  />
                </div>

                {/* Confidence IS the residual, and the threshold it was gated on
                    is read from the server rather than written here, so the
                    number on screen cannot drift from the number that decided
                    the matter. */}
                <SolveBlock
                  confidence={verdict.confidence}
                  threshold={confidenceThreshold()}
                  escrowReleased={settled}
                  held={held}
                />
              </div>}

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 20,
                  margin: "24px 0 20px",
                }}
              >
                <Stamp
                  variant={
                    // A held task is not a rejected one. `approved` is false in
                    // both cases, so reading it alone stamps REJECTED across a
                    // task that nobody has ruled on - and no escrow has moved
                    // either way.
                    held ? "held" : verdict.approved ? "approved" : "rejected"
                  }
                  large
                />
              </div>

              {/* "The AI verdict is the authorization to release funds" is this
                  protocol's claim, and a human ruling is an exception to it. The
                  reader must be able to see which kind of ruling this is. */}
              {reviewerOfModel(verdict.model) && (
                <p style={{ fontSize: 14, color: "var(--text-2)", marginBottom: 16 }}>
                  <strong>{evidenceMode ? "Signed by an independent human reviewer." : "Ruled by a human reviewer, not by the AI judge."}</strong>{" "}
                  Reviewer{" "}
                  <span className="data">
                    {truncateAddress(reviewerOfModel(verdict.model) as string, 4, 4)}
                  </span>
                  . The ruling and its hash are public, like any other.
                </p>
              )}

              {/* The inspection record. Server-rendered COMPLETE: every STATUS
                  and OUTTOL cell filled and the sigma row present, so the
                  verdict is readable with JS blocked, by a crawler, and if
                  hydration fails. The arm in the gutter animates over a
                  document that is already finished. */}
              <InspectionTable
                state={task.state}
                clauses={task.clauses}
                rulings={verdict.clauses}
              />

              {verdict.summary && (
                <p style={{ fontSize: 14, color: "var(--text-2)", marginTop: 20 }}>
                  {verdict.summary}
                </p>
              )}

              {/* ---- The receipt ---- */}
              {decided && (
                <div
                  style={{
                    marginTop: 28,
                    background: "var(--raised)",
                    border: "1px solid var(--border-strong)",
                    borderLeft: `2px solid ${
                      settled ? "var(--positive)" : "var(--negative)"
                    }`,
                    borderRadius: 2,
                    padding: "16px 20px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 24,
                  }}
                >
                  <div>
                    <div
                      className="label"
                      style={{
                        color: settled ? "var(--positive)" : "var(--negative)",
                      }}
                    >
                      {settled ? "RELEASED FROM ESCROW" : "RETURNED TO POSTER"}
                    </div>
                    {task.txSettle && (
                      <a
                        className="data tx-link"
                        href={explorerTxUrl(task.txSettle)}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          fontSize: 12,
                          color: "var(--text-muted)",
                          display: "block",
                          marginTop: 8,
                        }}
                      >
                        {truncateAddress(task.txSettle, 8, 8)}
                      </a>
                    )}
                    <div
                      className="data"
                      style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}
                    >
                      {task.decidedAt ? formatDateTime(task.decidedAt) : ""}
                    </div>
                  </div>
                  <div
                    className="data"
                    style={{ fontSize: 22, fontWeight: 600, whiteSpace: "nowrap" }}
                  >
                    {formatUsdc(task.bountyAmount)} {bountyUnit}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <MetaRow
        footnote={
          held
            ? "Held: nothing has been decided. No escrow has moved."
            : reclaimedNoRuling
              ? "Refunded to the poster. No ruling was made."
              : decided
              ? "This verdict is final. Rubric has no appeal process; the reasoning above is the record."
              : "No verdict yet. Escrow is untouched."
        }
        record={`RECORD ${recordNumber} · VERDICT`}
      />
    </article>
  );
}

function Empty({ heading, body }: { heading: string; body: string }) {
  return (
    <article>
      <h1 className="page-title">{heading}</h1>
      <p style={{ fontSize: 15, color: "var(--text-muted)", marginTop: 12 }}>
        {body}{" "}
        <Link href="/docket" style={{ color: "var(--accent)" }}>
          Back to the docket
        </Link>
        .
      </p>
      <MetaRow footnote="Nothing here." record="RECORD — NOT FOUND" />
    </article>
  );
}
