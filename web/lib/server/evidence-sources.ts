import "server-only";

import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  decodeArtifact, describeLegacyEvidence, inspectEvidence, MAX_ARTIFACT_BYTES,
  parseEvidence, parseExtendedCheck, type ExtendedClauseEvidence, type ExtendedEvidenceCheck,
} from "../evidence";
import { normalizeText, toHex } from "../hash";
import { readPngDimensions } from "./evidence-png";
import { observeWebsite } from "./evidence-website";
import { publicWebsiteUrl } from "../website-url";

type PdfObservation =
  | { kind: "found"; page: number; excerpt: string }
  | { kind: "absent"; pages: number; page?: number; excerpt?: string }
  | { kind: "manual"; reason: string; page?: number; excerpt?: string };

function readPdf(bytes: Uint8Array, phrase: string): Promise<PdfObservation> {
  return new Promise((resolve) => {
    // Let Node load the traced file and PDF.js's sibling worker module from disk.
    const entry = pathToFileURL(path.join(process.cwd(), "lib/server/evidence-pdf-worker.mjs"));
    const worker = new Worker(entry, {
      workerData: { bytes, phrase },
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 },
    });
    const unavailable: PdfObservation = { kind: "manual", reason: "PDF text extraction could not complete within the supported limits." };
    const finish = (result: PdfObservation) => {
      clearTimeout(timer);
      void worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(() => finish(unavailable), 4_000);
    worker.once("message", finish);
    worker.once("error", () => finish(unavailable));
    worker.once("exit", () => { clearTimeout(timer); resolve(unavailable); });
  });
}

class SourceUnavailable extends Error {}

async function readPinnedFile(url: string): Promise<Uint8Array> {
  const response = await fetch(url, {
    method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new SourceUnavailable(`GitHub returned HTTP ${response.status} or no file bytes.`);
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(MAX_ARTIFACT_BYTES);
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return bytes.subarray(0, length);
      if (chunk.value.length + length > bytes.length) {
        throw new SourceUnavailable(`The pinned GitHub file exceeds ${bytes.length.toLocaleString("en-US")} bytes.`);
      }
      bytes.set(chunk.value, length);
      length += chunk.value.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

type GithubCheck = Extract<ExtendedEvidenceCheck, { kind: "github" }>;
type WebsiteCheck = Extract<ExtendedEvidenceCheck, { kind: "web" }>;

async function websiteFinding(check: WebsiteCheck, finding: ExtendedClauseEvidence, bytes?: Uint8Array): Promise<ExtendedClauseEvidence> {
  const source = { url: check.url };
  if (!bytes) return { ...finding, source };
  const reference = new TextDecoder().decode(bytes).trim();
  if (publicWebsiteUrl(reference)?.href !== check.url) {
    const reason = "The uploaded reference does not match the sealed website URL.";
    return { ...finding, source, reason, observed: reference.slice(0, 180) };
  }
  const result = await observeWebsite(check.url);
  if (!result.ok) return { ...finding, source, passed: null, reason: result.reason, observed: result.reason };
  const passed = result.title === check.title;
  const observed = result.title;
  const reason = passed ? "The page title matches the sealed text." : observed
    ? "The page title differs from the sealed text." : "The HTML head has no title text.";
  return { ...finding, passed, observed, reason, source: { ...source, retrievedAt: result.retrievedAt, sha256: result.sha256 } };
}

async function githubFinding(check: GithubCheck, finding: ExtendedClauseEvidence): Promise<ExtendedClauseEvidence> {
  const { owner, repository, commit, path: filePath } = check;
  const suffix = `${owner}/${repository}/${commit}/${filePath}`;
  const source = { url: `https://github.com/${owner}/${repository}/blob/${commit}/${filePath}`, commit, path: filePath };
  if (!finding.sha256) return { ...finding, source };
  try {
    // The sealed identifiers are validated as path segments. Worker text and
    // provider responses never supply a host, credentials, redirect, or command.
    const pinned = await readPinnedFile(`https://raw.githubusercontent.com/${suffix}`);
    const digest = toHex(sha256(pinned));
    const passed = finding.sha256 === digest;
    return {
      ...finding, passed,
      reason: passed ? "The submitted file matches the pinned GitHub bytes." : "The submitted file differs from the pinned GitHub bytes.",
      expected: digest,
      observed: finding.sha256,
      source: { ...source, sha256: digest, retrievedAt: new Date().toISOString() },
    };
  } catch (error) {
    const reason = error instanceof SourceUnavailable ? error.message : "The pinned GitHub file could not be retrieved within the allowed request limits.";
    return { ...finding, source, passed: null, reason, observed: `Submitted SHA-256 ${finding.sha256}. ${reason}` };
  }
}

export async function inspectExtendedEvidence(clauses: string[], submission: string): Promise<ExtendedClauseEvidence[]> {
  const parsed = parseEvidence(submission);
  const normalized = clauses.map(normalizeText).filter(Boolean);
  const findings = inspectEvidence(clauses, submission).map((finding) => describeLegacyEvidence(normalized[finding.index], finding));
  // Work sequentially to cap live parser workers and requests per verification.
  for (const [index, clause] of normalized.entries()) {
    const check = parseExtendedCheck(clause);
    if (!check) continue;
    const artifact = parsed.ok ? parsed.packet.artifacts.find((file) => file.name === check.file) : undefined;
    const bytes = artifact ? decodeArtifact(artifact) : undefined;
    const missing = parsed.ok ? "The named evidence file is missing." : "The sealed submission is not a valid evidence packet.";
    const finding: ExtendedClauseEvidence = {
      index, kind: check.kind, file: check.file, passed: false,
      method: check.kind === "pdf" || check.kind === "web" ? "extracted" : "measured",
      expected: check.kind === "pdf" ? check.text : check.kind === "png" ? `${check.width} × ${check.height} px`
        : check.kind === "web" ? check.title
        : `The bytes at ${check.path} in commit ${check.commit}`,
      observed: bytes ? "File received." : missing,
      reason: bytes ? "File received." : missing,
      ...(bytes ? { bytes: bytes.length, sha256: toHex(sha256(bytes)) } : {}),
    };
    if (check.kind === "github") {
      findings.push(await githubFinding(check, finding));
    } else if (check.kind === "web") {
      findings.push(await websiteFinding(check, finding, bytes));
    } else if (check.kind === "png" && bytes) {
      const dimensions = readPngDimensions(bytes);
      if (dimensions) {
        const passed = dimensions.width === check.width && dimensions.height === check.height;
        const observed = `${dimensions.width} × ${dimensions.height} px`;
        findings.push({ ...finding, passed, observed, reason: passed ? "The PNG header dimensions match." : "The PNG header dimensions differ." });
      } else {
        const reason = "The file lacks a complete, checksummed PNG container. Inspect it manually.";
        findings.push({ ...finding, passed: null, reason, observed: reason });
      }
    } else if (check.kind === "pdf" && bytes) {
      const result = await readPdf(bytes, check.text).catch((): PdfObservation => ({ kind: "manual", reason: "PDF text extraction is unavailable." }));
      const reason = result.kind === "manual" ? result.reason
        : result.kind === "found" ? `The required phrase appears on page ${result.page}.`
        : `The required phrase was absent from the extracted text on all ${result.pages} pages.`;
      findings.push({
        ...finding, reason, passed: result.kind === "manual" ? null : result.kind === "found",
        observed: result.kind === "found" ? result.excerpt : reason,
        ...(result.page === undefined ? {} : { page: result.page, excerpt: result.excerpt }),
      });
    } else {
      findings.push(finding);
    }
  }
  return findings.sort((left, right) => left.index - right.index);
}
