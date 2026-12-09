/**
 * Verify the evidence workflow against a dedicated Devnet Rubric deployment.
 * Use disposable Devnet keypairs and test tokens only. See docs/winter-evidence.md.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair, Connection, PublicKey, SystemProgram, VersionedTransaction } from "@solana/web3.js";
import { AnchorProvider, Program } from "@anchor-lang/core";
import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { ed25519 } from "@noble/curves/ed25519.js";
import bs58 from "bs58";
import { createRequire } from "node:module";
import { EXAMPLE_CSV_CLAUSE, EXAMPLE_GITHUB_CLAUSE, EXAMPLE_PDF_CLAUSE, EXAMPLE_WEB_CLAUSE, EXAMPLE_WEBSITE_URL, encodeArtifact, serializeEvidence } from "../lib/evidence.ts";
import { fromHex, hashRubricHex, hashSubmissionHex, hashVerdictHex, sha256Bytes, toHex } from "../lib/hash.ts";
import { decisionHash, reviewAuthMessage } from "../lib/review.ts";
import { workerAuthMessage } from "../lib/worker-auth.ts";
import { disputeActionMessage } from "../lib/disputes.ts";
import { agentApprovalMessage, verifyAgentApproval } from "../lib/agent-approval.ts";
import { textPdf } from "../test/fixtures/text-pdf.mjs";
import { pngFixture } from "../test/fixtures/png.mjs";

const require = createRequire(import.meta.url);
const BN = require("bn.js");
const rpc = new Connection(process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com", "confirmed");
const app = new URL(process.env.EVIDENCE_APP || "http://127.0.0.1:4317");
const idl = JSON.parse(readFileSync(process.env.EVIDENCE_IDL || "lib/idl/rubric.json", "utf8"));
const programId = new PublicKey(idl.address);
const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, programId)[0];
const config = pda(Buffer.from("config"));
const limits = pda(Buffer.from("limits"));

function signer(role) {
  const file = process.env["EVIDENCE_" + role.toUpperCase() + "_FILE"];
  assert(file, "Missing disposable Devnet key file for " + role);
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file, "utf8"))));
}

function programFor(signer) {
  return new Program(idl, new AnchorProvider(rpc, {
    publicKey: signer.publicKey,
    async signTransaction(tx) {
      if (tx instanceof VersionedTransaction) tx.sign([signer]);
      else tx.partialSign(signer);
      return tx;
    },
  }, { commitment: "confirmed" }));
}

async function post(path, body, expected = 200) {
  const response = await fetch(new URL(path, app), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(75_000),
  });
  const payload = await response.json();
  assert.equal(response.status, expected, path + " " + JSON.stringify(payload));
  return payload;
}

function proof(signer, message, issuedAt) {
  return { signature: bs58.encode(ed25519.sign(new TextEncoder().encode(message), signer.secretKey.slice(0, 32))), issuedAt };
}

const local = process.argv.includes("--local-validator");
const genesis = await rpc.getGenesisHash();
if (local) {
  assert.equal(new URL(rpc.rpcEndpoint).hostname, "127.0.0.1", "Use a loopback RPC for local validation");
  assert.equal(genesis, process.env.RUBRIC_EVIDENCE_LOCAL_GENESIS, "Use the exact test validator genesis");
  assert(!["EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d", "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY"].includes(genesis));
} else {
  assert.equal(genesis, "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", "Devnet required");
}
assert.equal(app.hostname, "127.0.0.1", "Run the isolated app on loopback");
const poster = signer("poster");
const worker = signer("worker");
const verifier = signer("verifier");
const reviewer = signer("reviewer");
const disputeMode = process.argv.includes("--disputes");
const disputePolicy = pda(Buffer.from("dispute_policy"));
assert.equal(new Set([poster, worker, verifier, reviewer].map((key) => key.publicKey.toBase58())).size, 4);
const posterProgram = programFor(poster);
const workerProgram = programFor(worker);
const deployment = await rpc.getAccountInfo(programId);
assert(deployment?.executable, "A dedicated executable Devnet program is required");
if (process.argv.includes("--initialize")) {
  assert(process.env.EVIDENCE_IDL, "Pass the isolated Devnet IDL explicitly");
  const admin = signer("admin");
  const mint = new PublicKey(process.env.NEXT_PUBLIC_USDC_MINT);
  const feeRecipient = new PublicKey(process.env.EVIDENCE_FEE_RECIPIENT);
  const programData = PublicKey.findProgramAddressSync([programId.toBuffer()], deployment.owner)[0];
  const adminProgram = programFor(admin);
  if (!(await rpc.getAccountInfo(config))) {
    const initialized = await adminProgram.methods.initializeConfig(verifier.publicKey, mint, 200, feeRecipient)
      .accounts({ admin: admin.publicKey, config, program: programId, programData, systemProgram: SystemProgram.programId }).rpc();
    console.log("CONFIG", initialized);
  }
  if (!(await rpc.getAccountInfo(limits))) {
    const initialized = await adminProgram.methods.initializeLimits(new BN(5_000_000))
      .accounts({ admin: admin.publicKey, config, limits, systemProgram: SystemProgram.programId }).rpc();
    console.log("LIMITS", initialized);
  }
  if (disputeMode && !(await rpc.getAccountInfo(disputePolicy))) {
    const signature = await adminProgram.methods.initializeDisputePolicy(reviewer.publicKey)
      .accounts({ admin: admin.publicKey, config, policy: disputePolicy, systemProgram: SystemProgram.programId }).rpc();
    console.log("DISPUTE_POLICY", signature);
  }
}
const settings = await posterProgram.account.config.fetch(config);
const guard = await posterProgram.account.limits.fetch(limits);
const mint = settings.bountyMint;
const ata = (owner) => getAssociatedTokenAddressSync(mint, owner, true);
const balance = async (owner) => (await getAccount(rpc, ata(owner))).amount;
const feeDestination = settings.feeDestination;
assert(await rpc.getAccountInfo(ata(feeDestination)), "Create the test fee recipient token account first");
assert(settings.verifierAuthority.equals(verifier.publicKey), "The disposable verifier must match the tested Devnet config");
assert(!guard.paused, "The test program is paused");
const unit = 1_000_000n;
const fee = unit * BigInt(settings.feeBps) / 10_000n;
const posterTokens = await balance(poster.publicKey);
console.log(JSON.stringify({
  cluster: local ? "local-validator" : "devnet",
  slot: await rpc.getSlot(),
  program: programId.toBase58(),
  mint: mint.toBase58(),
  feeBps: settings.feeBps,
  posterTestUnits: posterTokens.toString(),
  posterLamports: await rpc.getBalance(poster.publicKey),
  workerLamports: await rpc.getBalance(worker.publicKey),
  verifierLamports: await rpc.getBalance(verifier.publicKey),
  reviewer: reviewer.publicKey.toBase58(),
}));
if (process.argv.includes("--probe")) process.exit(0);
assert(posterTokens >= unit * 2n, "Two test bounties require two test tokens");

const version2 = process.argv.includes("--v2");
const withPng = version2 && process.argv.includes("--png");
const withWeb = process.argv.includes("--web");
assert(!withWeb || (version2 && !withPng && !disputeMode), "Use --web with --v2, without --png or --disputes");
const title = version2 ? "Winter v2 evidence rehearsal" : "Winter evidence rehearsal";
let license;
if (version2) {
  const remote = await fetch("https://raw.githubusercontent.com/AtharvDhiman/rubric-protocol/cfc4ca9d6f8a6ce045218a0f4ca017fe9c46a9ea/LICENSE", {
    redirect: "error", signal: AbortSignal.timeout(8_000),
  });
  assert.equal(remote.status, 200, "The public rehearsal fixture must be retrievable");
  license = new Uint8Array(await remote.arrayBuffer());
}
const goodCsv = "id,status\n1,done\n2,done\n";
const expectedDigest = toHex(sha256Bytes(goodCsv));
const clauses = [
  EXAMPLE_CSV_CLAUSE,
  "[evidence:v1] SHA256 results.csv " + expectedDigest,
  ...(version2 ? [EXAMPLE_PDF_CLAUSE, EXAMPLE_GITHUB_CLAUSE] : []),
  ...(withPng ? ["[evidence:v2] PNG preview.png width=1 height=1"] : []),
  ...(withWeb ? [EXAMPLE_WEB_CLAUSE] : []),
  "The public notes name one reproducible lesson from the verification.",
];
const notes = "Run the same check on both CSVs to see that a missing column cannot be excused by public notes.";
const workerAddress = worker.publicKey.toBase58();
const reviewerAddress = reviewer.publicKey.toBase58();
const creatorAddress = poster.publicKey.toBase58();
const scenarios = [];
const agentScope = process.argv.includes("--agent-scope");

for (const shouldPass of [true, false]) {
  const deadline = Math.floor(Date.now() / 1000) + 3600;
  const draft = await post("/api/tasks", {
    title, clauses, creatorAddress, deadline, category: "Content", mint: mint.toBase58(), bountyAmount: unit.toString(),
  }, 201);
  assert.equal(draft.rubricHash, hashRubricHex({ title, clauses }));
  scenarios.push({ shouldPass, draft, deadline });
}

const terms = ({ draft, deadline }) => ({ taskId: draft.taskId, rubricHash: draft.rubricHash, deadline, bountyBaseUnits: unit.toString() });
const issuedAt = Math.floor(Date.now() / 1000);
const approval = agentScope ? {
  version: 1, genesis, program: programId.toBase58(), creator: creatorAddress, mint: mint.toBase58(),
  issuedAt, expiresAt: issuedAt + 1200, perTaskBaseUnits: unit.toString(), cumulativeBaseUnits: (unit * 2n).toString(), tasks: scenarios.map(terms),
} : null;
const approvalHash = approval && hashVerdictHex(approval);
const agentSignature = approval && bs58.encode(ed25519.sign(agentApprovalMessage(approval), poster.secretKey.slice(0, 32)));
if (approval) console.log("AGENT_APPROVAL", JSON.stringify({ approval, approvalHash, agentSignature }));

for (const scenario of scenarios) {
  const { shouldPass, draft, deadline } = scenario;
  const taskId = new BN(draft.taskId);
  const task = pda(Buffer.from("task"), poster.publicKey.toBuffer(), taskId.toArrayLike(Buffer, "le", 8));
  const escrow = ata(task);
  if (approval) {
    const check = { approval, signature: agentSignature, expectedApprovalHash: approvalHash, genesis, program: approval.program,
      creator: creatorAddress, mint: mint.toBase58(), now: Math.floor(Date.now() / 1000), task: terms(scenario) };
    assert(verifyAgentApproval(check), "Agent escrow creation requires the poster's exact signed scope");
    assert(!verifyAgentApproval({ ...check, task: { ...check.task, bountyBaseUnits: (unit + 1n).toString() } }));
    assert.equal(await rpc.getAccountInfo(task), null, "An agent cannot spend twice on an approved task PDA");
  }

  const seal = await posterProgram.methods.createTask(taskId, Array.from(fromHex(draft.rubricHash)), new BN(unit.toString()), new BN(deadline))
    .accounts({ creator: poster.publicKey, task, mint, creatorTokenAccount: ata(poster.publicKey) }).rpc();
  console.log("SEALED", shouldPass ? "pass" : "fail", task.toBase58(), seal);
  const confirm = (signature, kind) => post("/api/tasks/confirm", { id: draft.id, signature, kind });
  assert.equal((await confirm(seal, "create")).state, "OPEN");
  assert.equal(await balance(task), unit);
  Object.assign(scenario, { taskId, seal, confirm, task, escrow });
}

if (process.argv.includes("--prepare-only")) {
  console.log("OPEN_TASKS", JSON.stringify(scenarios.map(({ draft, task, seal }) => ({ record: draft.id, task: task.toBase58(), seal }))));
  process.exit(0);
}

let plan;
async function milestoneReceipt() {
  const response = await fetch(new URL(`/api/v1/milestone-plans/${plan.toBase58()}`, app), { signal: AbortSignal.timeout(15_000) });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body.plan;
}

async function readDisputeRecord(id) {
  const response = await fetch(new URL(`/api/v1/tasks/${id}/dispute`, app), { signal: AbortSignal.timeout(15_000) });
  assert.equal(response.status, 200);
  return response.json();
}

async function settleRehearsalDispute(draft, task, shouldPass, originalHash, revision) {
  const path = `/api/v1/tasks/${draft.id}/dispute`;
  const dispute = pda(Buffer.from("task_dispute"), task.toBuffer());
  const opened = await workerProgram.methods.openDispute("Check the recorded work against the sealed criteria", "Compare results.csv with the rubric. The revised file will include the required header and row.")
    .accounts({ participant: worker.publicKey, task, config, policy: disputePolicy, dispute, systemProgram: SystemProgram.programId }).rpc();
  assert.equal((await post(`/api/tasks/${draft.id}/verify`, {}, 409)).code, "DISPUTED");
  assert.equal((await readDisputeRecord(draft.id)).dispute.originalHash, originalHash);
  assert.equal((await post(path, { action: "settle" }, 409)).error, "An on-chain reviewer decision is required.");
  const intent = (action, wallet, hash) => {
    const address = wallet.publicKey.toBase58();
    const issuedAt = new Date().toISOString();
    return { address, proof: proof(wallet, disputeActionMessage(action, address, dispute.toBase58(), hash, issuedAt), issuedAt) };
  };
  let revised;
  let expectedHash = originalHash;
  if (revision) {
    expectedHash = hashSubmissionHex(revision);
    await post(path, { action: "stage_revision", content: revision, ...intent("stage revision", poster, expectedHash) }, 403);
    assert.equal((await post(path, { action: "stage_revision", content: revision, ...intent("stage revision", worker, expectedHash) })).submissionHash, expectedHash);
    assert.equal((await readDisputeRecord(draft.id)).revisionContent, null);
    revised = await workerProgram.methods.reviseDisputedWork(Array.from(fromHex(expectedHash)))
      .accounts({ worker: worker.publicKey, task, dispute }).rpc();
    assert.equal((await readDisputeRecord(draft.id)).revisionContent, revision);
  }
  const { observation } = await post(path, { action: "inspect", ...intent("inspect evidence", reviewer, expectedHash) });
  assert.equal(observation.submissionHash, expectedHash);
  assert.equal(observation.findings[0].passed, shouldPass);
  const evidenceHash = hashVerdictHex(observation);
  const stage = (invert, expected = 200) => {
    const issuedAt = new Date().toISOString();
    const decision = {
      clauses: [...observation.findings.map((item, index) => ({ index, passed: invert && index === 0 ? !item.passed : item.passed, reason: item.reason })),
        { index: observation.findings.length, passed: true, reason: "The public notes document the local rehearsal." }],
      summary: "Independent dispute review of the committed submission and evidence receipt.",
    };
    const message = reviewAuthMessage({ taskId: draft.id, reviewerAddress, decisionHash: decisionHash(decision, evidenceHash), issuedAt });
    return post(path, { action: "stage_decision", address: reviewerAddress, decision, evidenceHash, proof: proof(reviewer, message, issuedAt) }, expected);
  };
  await stage(true, 400);
  const ruling = await stage(false);
  const signed = await programFor(reviewer).methods.decideDispute(Array.from(fromHex(expectedHash)), ruling.approved, Array.from(fromHex(ruling.reasoningHash)))
    .accounts({ reviewer: reviewer.publicKey, task, config, policy: disputePolicy, dispute }).rpc();
  const result = await post(path, { action: "settle" });
  assert.deepEqual(await post(path, { action: "settle" }), result);
  const response = await fetch(new URL(`/api/tasks/${draft.id}`, app), { signal: AbortSignal.timeout(15_000) });
  assert.equal(response.status, 200);
  const { task: publicTask } = await response.json();
  assert.equal(publicTask.submissionHash, originalHash);
  console.log("DISPUTE", JSON.stringify({ address: dispute.toBase58(), opened, revised, signed, originalHash, reviewedSubmissionHash: expectedHash, settlement: result.signature }));
  return { ...result, verdict: publicTask.verdictJson };
}

if (process.argv.includes("--milestones")) {
  const planId = new BN(Date.now());
  plan = pda(Buffer.from("milestone_plan"), poster.publicKey.toBuffer(), planId.toArrayLike(Buffer, "le", 8));
  const [first, second] = scenarios;
  const walletPlan = await posterProgram.methods.sealMilestonePlan(planId, scenarios.map(({ taskId, deadline, draft }) => ({
    taskId, deadline: new BN(deadline), rubricHash: Array.from(fromHex(draft.rubricHash)), bountyAmount: new BN(unit.toString()),
  }))).accounts({
    creator: poster.publicKey, config, plan,
    firstTask: first.task, firstEscrow: first.escrow, firstMember: pda(Buffer.from("milestone_member"), first.task.toBuffer()),
    secondTask: second.task, secondEscrow: second.escrow, secondMember: pda(Buffer.from("milestone_member"), second.task.toBuffer()),
    systemProgram: SystemProgram.programId,
  }).rpc();
  const receipt = await milestoneReceipt();
  assert.equal(receipt.totalBounty, (unit * 2n).toString());
  assert.deepEqual(receipt.milestones.map(({ state }) => state), ["open", "open"]);
  console.log("PLAN", JSON.stringify({ address: plan.toBase58(), signature: walletPlan, total: receipt.totalBounty }));
}

for (const { shouldPass, draft, seal, confirm, task, escrow } of scenarios) {
  const workerAta = ata(worker.publicKey);
  const before = {
    poster: await balance(poster.publicKey), worker: await balance(worker.publicKey), fee: await balance(feeDestination),
  };
  const badCsv = "id,result\n1,done\n";
  const artifacts = [encodeArtifact("results.csv", new TextEncoder().encode(shouldPass && !disputeMode ? goodCsv : badCsv))];
  if (license) {
    artifacts.push(encodeArtifact("report.pdf", textPdf(["Rehearsal cover", shouldPass ? "Acceptance summary: fixture delivered." : "A different report."])));
    artifacts.push(encodeArtifact("LICENSE", shouldPass ? license : Uint8Array.from([...license, 10])));
  }
  if (withPng) artifacts.push(encodeArtifact("preview.png", pngFixture(shouldPass)));
  if (withWeb) artifacts.push(encodeArtifact("website.txt", Buffer.from(EXAMPLE_WEBSITE_URL)));
  const content = serializeEvidence(notes, artifacts);
  const submissionHash = hashSubmissionHex(content);
  const issuedAt = new Date().toISOString();
  const auth = proof(worker, workerAuthMessage({ taskId: draft.id, workerAddress, submissionHash, issuedAt }), issuedAt);
  const staged = await post("/api/tasks/" + draft.id + "/submit", { content, workerAddress, proof: auth });
  assert.equal(staged.submissionHash, submissionHash);
  const submitted = await workerProgram.methods.submitWork(Array.from(fromHex(submissionHash)))
    .accounts({ worker: worker.publicKey, task, mint, workerTokenAccount: workerAta }).rpc();
  console.log("SUBMITTED", draft.id, submitted);
  const unrelated = await post("/api/tasks/confirm", { id: draft.id, signature: seal, kind: "submit" }, 409);
  assert.match(unrelated.error, /does not confirm/);
  assert.equal((await confirm(submitted, "submit")).state, "SUBMITTED");

  if (disputeMode) {
    const revision = shouldPass ? serializeEvidence(notes, [encodeArtifact("results.csv", new TextEncoder().encode(goodCsv)), ...artifacts.slice(1)]) : null;
    const ruling = await settleRehearsalDispute(draft, task, shouldPass, submissionHash, revision);
    const account = await posterProgram.account.task.fetch(task);
    assert.equal(toHex(Uint8Array.from(account.verdict.reasoningHash)), hashVerdictHex(ruling.verdict));
    assert.equal(await rpc.getAccountInfo(escrow), null);
    assert.equal(await balance(poster.publicKey), before.poster + (shouldPass ? 0n : unit));
    assert.equal(await balance(worker.publicKey), before.worker + (shouldPass ? unit - fee : 0n));
    assert.equal(await balance(feeDestination), before.fee + (shouldPass ? fee : 0n));
    if (plan && shouldPass) assert.equal(await balance(scenarios[1].task), unit);
    console.log("PROVED", JSON.stringify({ case: shouldPass ? "revised payout" : "dispute refund", task: task.toBase58(), record: draft.id, settlement: ruling.signature, reasoningHash: ruling.reasoningHash }));
    continue;
  }

  const verified = await post("/api/tasks/" + draft.id + "/verify");
  assert.equal(verified.outcome, "needs_manual_review");
  assert.equal(verified.evidence.version, version2 ? 2 : 1);
  assert.equal(verified.evidence.submissionHash, submissionHash);
  assert.equal(verified.evidence.findings[0].passed, shouldPass);
  assert.equal(verified.evidence.findings[0].rows, shouldPass ? 2 : 1);
  assert.deepEqual(verified.evidence.findings[0].missingColumns, shouldPass ? [] : ["status"]);
  assert.equal(verified.evidence.findings[1].kind, "sha256");
  assert.equal(verified.evidence.findings[1].passed, shouldPass);
  const evidenceHash = version2 ? hashVerdictHex(verified.evidence) : undefined;
  if (version2) {
    assert.equal(verified.evidence.rubricHash, draft.rubricHash);
    const [, , pdf, github] = verified.evidence.findings;
    assert.equal(pdf.kind, "pdf");
    assert.equal(pdf.passed, shouldPass);
    if (shouldPass) {
      assert.equal(pdf.page, 2);
      assert.match(pdf.excerpt, /Acceptance summary/);
    }
    assert.equal(github.kind, "github");
    assert.equal(github.passed, shouldPass);
    assert.equal(github.source.path, "LICENSE");
    assert.equal(github.source.commit, "cfc4ca9d6f8a6ce045218a0f4ca017fe9c46a9ea");
    assert.equal(hashVerdictHex((await post(`/api/tasks/${draft.id}/verify`)).evidence), evidenceHash);
  }
  if (withPng) {
    const png = verified.evidence.findings[4];
    assert.equal(png.kind, "png");
    assert.equal(png.passed, shouldPass);
    assert.equal(png.observed, shouldPass ? "1 × 1 px" : "2 × 1 px");
  }
  if (withWeb) {
    const website = verified.evidence.findings[4];
    assert.equal(website.kind, "web");
    assert.equal(website.passed, true, website.reason);
    assert.equal(website.observed, "Example Domains");
    assert.equal(website.source.url, EXAMPLE_WEBSITE_URL);
    assert.match(website.source.sha256, /^[a-f0-9]{64}$/);
    assert(Number.isFinite(Date.parse(website.source.retrievedAt)));
  }
  assert.equal(await balance(task), unit);
  assert.equal((await confirm(submitted, "submit")).state, "HELD");
  console.log("HELD", JSON.stringify(verified.evidence));

  const decide = (passed, expected, signedReceipt = evidenceHash) => {
    const issuedAt = new Date().toISOString();
    const decision = {
      clauses: [...verified.evidence.findings.map((finding) => ({
        index: finding.index, passed: finding.index === 0 ? passed : finding.passed, reason: finding.reason,
      })), { index: clauses.length - 1, passed: true, reason: "The notes describe how to reproduce the CSV comparison." }],
      summary: "Reviewed the sealed evidence and its public notes.",
    };
    const message = reviewAuthMessage({ taskId: draft.id, reviewerAddress, decisionHash: decisionHash(decision, signedReceipt), issuedAt });
    return post("/api/tasks/" + draft.id + "/review", {
      reviewerAddress, decision, evidenceHash: signedReceipt, proof: proof(reviewer, message, issuedAt),
    }, expected);
  };
  if (version2) assert.equal((await decide(shouldPass, 409, "f".repeat(64))).code, "EVIDENCE_RECEIPT_MISMATCH");
  assert.equal((await decide(!shouldPass, 400)).code, "EVIDENCE_CONFLICT");
  assert.equal(await balance(task), unit);
  const ruling = await decide(shouldPass, 200);
  assert.equal(ruling.state, shouldPass ? "SETTLED" : "REFUNDED");
  if (version2) assert.equal(ruling.verdict.reviewProof.evidenceHash, evidenceHash);
  console.log("RULED", ruling.state, ruling.signature);
  const account = await posterProgram.account.task.fetch(task);
  assert.equal(toHex(Uint8Array.from(account.verdict.reasoningHash)), hashVerdictHex(ruling.verdict));
  assert.equal(await rpc.getAccountInfo(escrow), null);
  assert.equal(await balance(poster.publicKey), before.poster + (shouldPass ? 0n : unit));
  assert.equal(await balance(worker.publicKey), before.worker + (shouldPass ? unit - fee : 0n));
  assert.equal(await balance(feeDestination), before.fee + (shouldPass ? fee : 0n));
  const replay = await decide(shouldPass, 409);
  assert(replay.error);
  if (plan) {
    assert.deepEqual((await milestoneReceipt()).milestones.map(({ state }) => state), shouldPass ? ["settled", "open"] : ["settled", "refunded"]);
    if (shouldPass) assert.equal(await balance(scenarios[1].task), unit);
  }
  console.log("PROVED", JSON.stringify({
    case: shouldPass ? "payout" : "refund", evidenceVersion: verified.evidence.version,
    task: task.toBase58(), record: draft.id, seal, submitted, settlement: ruling.signature,
    reasoningHash: hashVerdictHex(ruling.verdict), evidenceHash, testUnitsToWorker: shouldPass ? (unit - fee).toString() : "0",
    testUnitsToPoster: shouldPass ? "0" : unit.toString(),
    feeTestUnits: shouldPass ? fee.toString() : "0",
  }));
}
