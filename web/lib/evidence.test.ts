import { describe, expect, it } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { hashSubmissionHex, toHex } from "./hash";
import {
  encodeArtifact, EXAMPLE_CSV_CLAUSE, inspectEvidence, isEvidenceRubric,
  parseEvidence, serializeEvidence, validateEvidenceClauses,
} from "./evidence";

const encode = (text: string) => new TextEncoder().encode(text);
const artifact = (text: string, name = "results.csv") => encodeArtifact(name, encode(text));
const csv = "id,status\r\n1,\"ok, true\"\r\n2,\"line one\nline \"\"two\"\"\"\r\n";
const digest = toHex(sha256(encode(csv)));
const hashClause = "[evidence:v1] SHA256 results.csv " + digest;
const packet = (text: string) => serializeEvidence("Test notes", [artifact(text)]);

describe("versioned artifact evidence", () => {
  it("leaves ordinary clauses alone and rejects malformed evidence rules", () => {
    expect(isEvidenceRubric(["Link to the investigation."])).toBe(false);
    expect(validateEvidenceClauses([EXAMPLE_CSV_CLAUSE, hashClause])).toEqual([]);
    expect(validateEvidenceClauses(["", "[evidence:v2] CSV report.csv rows>=0 columns=id", "[evidence:v1] CSV report.csv rows>=2 columns=id,id"])).toHaveLength(2);
  });

  it("reproduces the packet and preserves exact CSV bytes through the submission hash", () => {
    const first = serializeEvidence("é\r\nnote", [artifact(csv), artifact("one", "a.txt")]);
    const second = serializeEvidence("e\u0301\nnote ", [artifact("one", "a.txt"), artifact(csv)]);
    expect(first).toBe(second);
    expect(parseEvidence(first).ok).toBe(true);
    expect(hashSubmissionHex(packet(csv))).not.toBe(hashSubmissionHex(packet(csv.replaceAll("\r\n", "\n"))));
  });

  it("links clause indices to measured rows, required columns, bytes and the exact SHA-256", () => {
    expect(inspectEvidence(["Human clause.", EXAMPLE_CSV_CLAUSE, hashClause], packet(csv))).toMatchObject([
      { index: 1, kind: "csv", passed: true, rows: 2, missingColumns: [], sha256: digest, bytes: encode(csv).length },
      { index: 2, kind: "sha256", passed: true, sha256: digest },
    ]);
  });

  it("reports missing columns, too few rows and altered bytes without discarding evidence", () => {
    expect(inspectEvidence([EXAMPLE_CSV_CLAUSE, hashClause], packet("id,other\n1,ok"))).toMatchObject([
      { passed: false, rows: 1, missingColumns: ["status"] },
      { passed: false, kind: "sha256" },
    ]);
  });

  it.each(["id,status\nx", "id,status\n,", "id,id\n1,2", "id,status\n\"unclosed", "id,status\n\"a\"x,b"])(
    "fails malformed CSV %j",
    (text) => {
      expect(inspectEvidence([EXAMPLE_CSV_CLAUSE], packet(text))[0]).toMatchObject({ passed: false, kind: "csv" });
    },
  );

  it("fails missing files and malformed packets", () => {
    expect(inspectEvidence([EXAMPLE_CSV_CLAUSE], serializeEvidence("", [artifact("x", "other.csv")]))[0].reason).toMatch(/missing/);
    expect(inspectEvidence([EXAMPLE_CSV_CLAUSE], "A plaintext claim of 99 rows")[0].passed).toBe(false);
  });

  it("rejects alternate encodings, duplicate keys and unsafe filenames", () => {
    expect(parseEvidence(packet("a").replace("YQ==", "YR==")).ok).toBe(false);
    expect(parseEvidence(packet("a").replace('"version":1', '"version":2,"version":1')).ok).toBe(false);
    expect(parseEvidence(serializeEvidence("", [artifact("x", "../x")])).ok).toBe(false);
    expect(parseEvidence(serializeEvidence("", [artifact("x", "x\n")])).ok).toBe(false);
  });

  it("bounds file count, total size and public notes", () => {
    expect(parseEvidence(serializeEvidence("", [artifact("x".repeat(12_001))])).ok).toBe(false);
    expect(parseEvidence(serializeEvidence("x".repeat(2_001), [artifact("a")])).ok).toBe(false);
    expect(parseEvidence(serializeEvidence("", Array.from({ length: 5 }, (_, i) => artifact("x", i + ".txt")))).ok).toBe(false);
  });
});
