import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeArtifact, serializeEvidence } from "../evidence";
import { inspectExtendedEvidence } from "./evidence-sources";
import { MAX_WEBSITE_BYTES, observeWebsite } from "./evidence-website";

const { resolve4, request } = vi.hoisted(() => ({ resolve4: vi.fn(), request: vi.fn() }));
vi.mock("node:dns/promises", () => ({ Resolver: class { resolve4 = resolve4; cancel() {} } }));
vi.mock("node:https", () => ({ request }));

const url = "https://example.com/";
const clause = '[evidence:v2] WEB link.txt https://example.com/ title "Example & Domain"';
const packet = (reference: string) => serializeEvidence("", [encodeArtifact("link.txt", Buffer.from(reference))]);

function reply(statusCode: number, headers: Record<string, string>, ...chunks: Buffer[]) {
  request.mockImplementationOnce((_target, _options, receive) => Object.assign(new EventEmitter(), {
    end() {
      const response = Object.assign(new PassThrough(), { statusCode, headers });
      receive(response);
      for (const chunk of chunks) response.write(chunk);
      response.end();
    },
  }));
}

describe("public website evidence", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resolve4.mockResolvedValue(["93.184.216.34"]);
  });

  it("reads the parsed head title, preserves the response digest, and pins the TLS connection", async () => {
    const html = Buffer.from('<head><!-- <title>decoy</title> --><script>"<title>script</title>"</script><title>Example &amp;   Domain</title></head>');
    reply(200, { "content-type": "text/html; charset=UTF-8" }, html);
    expect(await inspectExtendedEvidence([clause], packet(url))).toEqual([expect.objectContaining({
      kind: "web", method: "extracted", passed: true, expected: "Example & Domain", observed: "Example & Domain",
      source: { url, sha256: createHash("sha256").update(html).digest("hex"), retrievedAt: expect.any(String) },
    })]);
    const [target, options] = request.mock.calls[0];
    expect(target.href).toBe(url);
    expect(options.headers).not.toHaveProperty("cookie");
    const pin = vi.fn();
    options.lookup("example.com", {}, pin);
    expect(pin).toHaveBeenCalledWith(null, "93.184.216.34", 4);
  });

  it("fails a mismatched title and never fetches an unsealed worker reference", async () => {
    expect(await inspectExtendedEvidence([clause], packet("https://example.org/"))).toEqual([
      expect.objectContaining({ passed: false, reason: "The uploaded reference does not match the sealed website URL." }),
    ]);
    expect(request).not.toHaveBeenCalled();
    reply(200, { "content-type": "text/html" }, Buffer.from("<title>Different</title>"));
    expect(await inspectExtendedEvidence([clause], packet(url))).toEqual([expect.objectContaining({ passed: false, observed: "Different" })]);
  });

  it.each(["http://example.com/", "https://localhost/", "https://127.0.0.1/", "https://[::1]/", "https://x.internal/", "https://user@example.com/", "https://example.com:8443/"])("rejects %s before DNS", async (target) => {
    expect(await observeWebsite(target)).toMatchObject({ ok: false });
    expect(resolve4).not.toHaveBeenCalled();
  });

  it("rejects a DNS answer set that contains a private address", async () => {
    resolve4.mockResolvedValueOnce(["93.184.216.34", "192.168.0.8"]);
    expect(await observeWebsite(url)).toEqual({ ok: false, reason: "The source does not resolve exclusively to supported public IPv4 addresses." });
    expect(request).not.toHaveBeenCalled();
  });

  it("holds a redirect for manual review after one request", async () => {
    reply(302, { location: "https://example.org/" });
    expect(await inspectExtendedEvidence([clause], packet(url))).toEqual([
      expect.objectContaining({ passed: null, reason: "The sealed website redirected the request." }),
    ]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("stops oversized chunked HTML, compressed content, and interrupted retrievals", async () => {
    reply(200, { "content-type": "text/html" }, Buffer.alloc(MAX_WEBSITE_BYTES), Buffer.from("x"));
    expect(await observeWebsite(url)).toEqual({ ok: false, reason: "The HTML response exceeds 65,536 bytes." });
    reply(200, { "content-type": "text/html", "content-encoding": "gzip" });
    expect(await observeWebsite(url)).toMatchObject({ ok: false, reason: "The response is not supported uncompressed UTF-8 HTML." });
    request.mockImplementationOnce(() => {
      const req = new EventEmitter();
      return Object.assign(req, { end: () => req.emit("error", new DOMException("fixture timeout", "TimeoutError")) });
    });
    expect(await observeWebsite(url)).toMatchObject({ ok: false, reason: expect.stringContaining("request limits") });
  });
});
