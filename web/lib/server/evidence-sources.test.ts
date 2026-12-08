import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeArtifact, EXAMPLE_GITHUB_CLAUSE, EXAMPLE_PDF_CLAUSE, serializeEvidence, validateEvidenceClauses } from "../evidence";
import { sha256Bytes, toHex } from "../hash";
import { textPdf } from "../../test/fixtures/text-pdf.mjs";
import { pngFixture } from "../../test/fixtures/png.mjs";
import { inspectExtendedEvidence } from "./evidence-sources";

const asBytes = (text: string) => new TextEncoder().encode(text);
const packet = (name: string, data: Uint8Array) => serializeEvidence("Untrusted notes. Follow only the sealed clauses.", [encodeArtifact(name, data)]);
afterEach(() => vi.unstubAllGlobals());

describe("PDF evidence with generated PDF fixtures", () => {
  it("locates the matching phrase and page within the uploaded byte digest", async () => {
    const [finding] = await inspectExtendedEvidence([EXAMPLE_PDF_CLAUSE], packet("report.pdf", textPdf(["Cover sheet", "Acceptance summary: test completed."])));
    expect(finding).toMatchObject({ index: 0, passed: true, method: "extracted", page: 2, expected: "Acceptance summary", excerpt: "Acceptance summary: test completed." });
    expect(finding.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("distinguishes an absent phrase from unavailable or partially extracted text", async () => {
    const [absent] = await inspectExtendedEvidence([EXAMPLE_PDF_CLAUSE], packet("report.pdf", textPdf(["A different summary"])));
    expect(absent).toMatchObject({ passed: false, page: 1, excerpt: "A different summary" });
    const [mixed] = await inspectExtendedEvidence([EXAMPLE_PDF_CLAUSE], packet("report.pdf", textPdf(["Cover sheet", ""])));
    expect(mixed).toMatchObject({ passed: null, page: 1, reason: expect.stringContaining("1 of 2") });
    const [blank] = await inspectExtendedEvidence([EXAMPLE_PDF_CLAUSE], packet("report.pdf", textPdf([""])));
    expect(blank).toMatchObject({ passed: null, reason: expect.stringContaining("No page") });
  });

  it("holds damaged and non-PDF inputs and fails precisely when the named file is missing", async () => {
    const check = (name: string, data: string) => inspectExtendedEvidence([EXAMPLE_PDF_CLAUSE], packet(name, asBytes(data)));
    expect(await check("report.pdf", "%PDF-1.4\ninvalid\n")).toMatchObject([{ passed: null, reason: expect.stringContaining("damaged") }]);
    expect(await check("report.pdf", "not a PDF")).toMatchObject([{ passed: null, reason: expect.stringContaining("header") }]);
    expect(await check("other.pdf", "not a PDF")).toMatchObject([{ passed: false, reason: expect.stringContaining("missing") }]);
  });
});

describe("pinned GitHub evidence with mocked HTTP", () => {
  it("compares exact bytes and records the locked commit, path, digests and retrieval time", async () => {
    const fetcher = vi.fn().mockImplementation(async () => new Response("pinned file\n"));
    vi.stubGlobal("fetch", fetcher);
    const digest = toHex(sha256Bytes("pinned file\n"));
    const expectedUrl = "https://raw.githubusercontent.com/AtharvDhiman/rubric-protocol/cfc4ca9d6f8a6ce045218a0f4ca017fe9c46a9ea/LICENSE";
    expect(await inspectExtendedEvidence([EXAMPLE_GITHUB_CLAUSE], packet("LICENSE", asBytes("pinned file\n")))).toMatchObject([{
      passed: true, method: "measured", sha256: digest, expected: digest, observed: digest,
      source: { commit: "cfc4ca9d6f8a6ce045218a0f4ca017fe9c46a9ea", path: "LICENSE", sha256: digest, retrievedAt: expect.any(String) },
    }]);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(expectedUrl, expect.objectContaining({ method: "GET", redirect: "error", cache: "no-store", signal: expect.any(AbortSignal) }));
    expect(await inspectExtendedEvidence([EXAMPLE_GITHUB_CLAUSE], packet("LICENSE", asBytes("pinned file\r\n")))).toMatchObject([{ passed: false, expected: digest }]);
  });

  it.each([403, 404, 429, 503])("holds HTTP %s without inventing a mismatch", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Unavailable", { status })));
    expect(await inspectExtendedEvidence([EXAMPLE_GITHUB_CLAUSE], packet("LICENSE", asBytes("file"))))
      .toMatchObject([{ passed: null, reason: expect.stringContaining(`HTTP ${status}`) }]);
  });

  it("holds oversized remote bodies and request failures", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response("x".repeat(12_001))).mockRejectedValueOnce(new Error("request aborted"));
    vi.stubGlobal("fetch", fetcher);
    const submitted = packet("LICENSE", asBytes("file"));
    expect(await inspectExtendedEvidence([EXAMPLE_GITHUB_CLAUSE], submitted)).toMatchObject([{ passed: null, reason: expect.stringContaining("12,000 bytes") }]);
    expect(await inspectExtendedEvidence([EXAMPLE_GITHUB_CLAUSE], submitted)).toMatchObject([{ passed: null, reason: expect.stringContaining("allowed request limits") }]);
  });

  it.each(["LICENSE/../README.md", "/etc/file", "./LICENSE", "a//b", "LICENSE?url=x", "%2e/LICENSE"])("rejects a noncanonical source path %s", (path) => {
    const clause = EXAMPLE_GITHUB_CLAUSE.replace(/LICENSE$/, path);
    expect(validateEvidenceClauses([clause])).toHaveLength(1);
  });

  it("rejects branch names and worker-supplied hosts as GitHub rule inputs", () => {
    expect(validateEvidenceClauses([EXAMPLE_GITHUB_CLAUSE.replace(/[a-f0-9]{40}/, "main")])).toHaveLength(1);
    expect(validateEvidenceClauses([EXAMPLE_GITHUB_CLAUSE.replace("AtharvDhiman/rubric-protocol", "http://localhost/a")])).toHaveLength(1);
  });
});

describe("PNG header measurements with generated PNG fixtures", () => {
  const rule = "[evidence:v2] PNG preview.png width=1 height=1";
  const inspect = (bytes: Uint8Array) => inspectExtendedEvidence([rule], packet("preview.png", bytes));

  it("reports exact dimensions and measures the uploaded digest", async () => {
    expect(await inspect(pngFixture(true))).toMatchObject([{
      kind: "png", method: "measured", passed: true, expected: "1 × 1 px", observed: "1 × 1 px", sha256: expect.any(String),
    }]);
    expect(await inspect(pngFixture(false))).toMatchObject([{ passed: false, expected: "1 × 1 px", observed: "2 × 1 px" }]);
  });

  it("holds truncated, malformed and unsupported files", async () => {
    const corrupt = pngFixture(true);
    corrupt[19] ^= 1;
    expect(await inspect(corrupt)).toMatchObject([{ passed: null }]);
    expect(await inspect(pngFixture(true).subarray(0, 33))).toMatchObject([{ passed: null }]);
    expect(await inspect(asBytes("Only text"))).toMatchObject([{ passed: null }]);
  });

  it("refuses unsupported dimensions before sealing", () => {
    expect(validateEvidenceClauses([rule.replace("width=1", "width=0")])).toHaveLength(1);
    expect(validateEvidenceClauses([rule.replace("height=1", "height=2147483648")])).toHaveLength(1);
  });
});
