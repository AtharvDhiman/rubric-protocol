import { sha256 } from "@noble/hashes/sha2.js";
import { normalizeText, toHex } from "./hash";

export const MAX_ARTIFACT_BYTES = 12_000;
export const MAX_ARTIFACTS = 4;
export const MAX_EVIDENCE_NOTES = 2_000;
export const EXAMPLE_CSV_CLAUSE = "[evidence:v1] CSV results.csv rows>=2 columns=id,status";

const marker = "[evidence:";
const fileName = "[A-Za-z0-9][A-Za-z0-9._-]{0,63}";
const filePattern = new RegExp("^" + fileName + "(?![\\s\\S])");
const csvPattern = new RegExp(
  "^\\[evidence:v1\\] CSV (" + fileName + ") rows>=([1-9][0-9]{0,3}) columns=([A-Za-z0-9_,]+)$"
);
const digestPattern = new RegExp(
  "^\\[evidence:v1\\] SHA256 (" + fileName + ") ([a-f0-9]{64})$"
);

type Check =
  | { kind: "csv"; file: string; minRows: number; columns: string[] }
  | { kind: "sha256"; file: string; digest: string };

export function isEvidenceRubric(clauses: string[]): boolean {
  return clauses.some((clause) => normalizeText(clause).toLowerCase().startsWith(marker));
}

function parseCheck(clause: string): Check | null {
  const normalized = normalizeText(clause);
  const csv = csvPattern.exec(normalized);
  if (csv) {
    const columns = csv[3].split(",");
    if (columns.some((column) => !column) || new Set(columns).size !== columns.length) return null;
    return { kind: "csv", file: csv[1], minRows: Number(csv[2]), columns };
  }
  const digest = digestPattern.exec(normalized);
  return digest ? { kind: "sha256", file: digest[1], digest: digest[2] } : null;
}

export function validateEvidenceClauses(clauses: string[]): string[] {
  return clauses.filter((clause) => normalizeText(clause))
    .flatMap((clause, index) =>
      isEvidenceRubric([clause]) && !parseCheck(clause)
        ? ["Clause " + (index + 1) + " has an invalid evidence rule."]
        : []
    );
}

export type Artifact = { name: string; base64: string };
type Packet = { version: 1; notes: string; artifacts: Artifact[] };
type PacketResult = { ok: true; packet: Packet } | { ok: false; error: string };

export function encodeArtifact(name: string, bytes: Uint8Array): Artifact {
  return { name, base64: btoa(String.fromCharCode(...bytes)) };
}

export function decodeArtifact(artifact: Artifact): Uint8Array {
  return Uint8Array.from(atob(artifact.base64), (character) => character.charCodeAt(0));
}

export function serializeEvidence(notes: string, artifacts: Artifact[]): string {
  return JSON.stringify({
    version: 1,
    notes: notes.normalize("NFC").replace(/\r\n?/g, "\n").trim(),
    artifacts: artifacts.map(({ name, base64 }) => ({ name, base64 }))
      .sort((left, right) => left.name < right.name ? -1 : Number(left.name > right.name)),
  });
}

export function parseEvidence(content: string): PacketResult {
  const invalid = { ok: false, error: "Submit a version 1 evidence packet with named files and optional public notes." } as const;
  if (content.length > 20_000) return invalid;
  let raw: Packet;
  try {
    raw = JSON.parse(content);
  } catch {
    return invalid;
  }
  if (!raw || raw.version !== 1 || typeof raw.notes !== "string" ||
      !Array.isArray(raw.artifacts) || raw.artifacts.length < 1 || raw.artifacts.length > MAX_ARTIFACTS) {
    return invalid;
  }
  if (raw.notes.length > MAX_EVIDENCE_NOTES) {
    return { ok: false, error: "Evidence notes are limited to " + MAX_EVIDENCE_NOTES + " characters." };
  }

  const names = new Set<string>();
  let size = 0;
  for (const artifact of raw.artifacts) {
    if (!artifact || typeof artifact.name !== "string" || !filePattern.test(artifact.name) ||
        names.has(artifact.name) || typeof artifact.base64 !== "string" ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(artifact.base64) || artifact.base64.length % 4 !== 0) {
      return { ok: false, error: "Files must be nonempty and have unique names using letters, numbers, dots, underscores or dashes." };
    }
    const bytes = decodeArtifact(artifact);
    if (encodeArtifact(artifact.name, bytes).base64 !== artifact.base64) return invalid;
    names.add(artifact.name);
    size += bytes.length;
    if (size > MAX_ARTIFACT_BYTES) {
      return { ok: false, error: "Files are limited to " + MAX_ARTIFACT_BYTES + " bytes combined." };
    }
  }
  // Canonical round-trip rejects duplicate keys, extra fields, and alternate encodings.
  if (content !== serializeEvidence(raw.notes, raw.artifacts)) return invalid;
  return { ok: true, packet: raw };
}

function readCsv(bytes: Uint8Array): { rows: number; columns: string[] } {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  // Each token is one quoted or unquoted cell followed by its delimiter.
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/gy;
  let cells: string[] = [];
  let columns: string[] | undefined;
  let rows = 0;
  let position = 0;
  let delimiter = ",";
  while (position < text.length || delimiter === ",") {
    const token = cell.exec(text);
    if (!token || token[0].includes("\0")) throw new Error("Invalid CSV");
    position = cell.lastIndex;
    cells.push(token[1] === undefined ? token[2] : token[1].replace(/""/g, '"'));
    delimiter = token[3];
    if (delimiter === ",") continue;
    if (!columns) {
      if (cells.some((value) => !value.trim()) || new Set(cells).size !== cells.length) {
        throw new Error("CSV headers must be nonempty and unique");
      }
      columns = cells;
    } else {
      if (cells.length !== columns.length || cells.every((value) => !value.trim())) {
        throw new Error("CSV rows must match the header width and contain data");
      }
      rows++;
    }
    cells = [];
  }
  return { rows, columns: columns ?? [] };
}

export type ClauseEvidence = {
  index: number;
  file: string | null;
  kind: "csv" | "sha256" | "invalid";
  passed: boolean;
  reason: string;
  sha256?: string;
  bytes?: number;
  rows?: number;
  missingColumns?: string[];
};

export function inspectEvidence(clauses: string[], submission: string): ClauseEvidence[] {
  const parsed = parseEvidence(submission);
  return clauses.map(normalizeText).filter(Boolean).flatMap<ClauseEvidence>((clause, index) => {
    if (!isEvidenceRubric([clause])) return [];
    const check = parseCheck(clause);
    if (!check) return [{ index, file: null, kind: "invalid", passed: false, reason: "Invalid sealed evidence rule." }];
    const { kind, file } = check;
    const finding = { index, kind, file };
    const artifact = parsed.ok ? parsed.packet.artifacts.find((item) => item.name === file) : undefined;
    if (!artifact) {
      return [{ ...finding, passed: false, reason: parsed.ok ? "The named file is missing." : "The sealed submission is not a valid evidence packet." }];
    }
    const bytes = decodeArtifact(artifact);
    const measured = { ...finding, bytes: bytes.length, sha256: toHex(sha256(bytes)) };
    if (check.kind === "sha256") {
      const passed = measured.sha256 === check.digest;
      return [{ ...measured, passed, reason: passed ? "The exact file bytes match the sealed SHA-256." : "The file digest differs from the sealed SHA-256." }];
    }
    try {
      const { rows, columns } = readCsv(bytes);
      const missingColumns = check.columns.filter((column) => !columns.includes(column));
      const passed = rows >= check.minRows && missingColumns.length === 0;
      const reason = rows + " data rows (minimum " + check.minRows + "). " +
        (missingColumns.length ? "Missing columns: " + missingColumns.join(", ") + "." : "All required columns found.");
      return [{ ...measured, passed, reason, rows, missingColumns }];
    } catch {
      return [{ ...measured, passed: false, reason: "The file is not a rectangular UTF-8 CSV with a unique header and nonblank data rows." }];
    }
  });
}
