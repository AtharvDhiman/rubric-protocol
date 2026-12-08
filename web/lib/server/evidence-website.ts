import "server-only";

import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { isIPv4 } from "node:net";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { normalizeText, toHex } from "../hash";
import { sha256 } from "@noble/hashes/sha2.js";
import { publicWebsiteUrl } from "../website-url";

export const MAX_WEBSITE_BYTES = 65_536;
const TIMEOUT_MS = 4_000;

function publicIp(address: string): boolean {
  if (!isIPv4(address)) return false;
  const [a, b, c] = address.split(".").map(Number);
  // Exclude private, link-local, documentation, benchmark and reserved blocks.
  return a !== 0 && a !== 10 && a !== 127 && a < 224 && !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 169 && b === 254) && !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && ((b === 0 && [0, 2].includes(c)) || (b === 88 && c === 99) || b === 168)) &&
    !(a === 198 && ([18, 19].includes(b) || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113);
}

async function findPublicIp(hostname: string, signal: AbortSignal): Promise<string> {
  const resolver = new Resolver({ timeout: TIMEOUT_MS, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.throwIfAborted();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const addresses = await resolver.resolve4(hostname);
    if (!addresses.length || addresses.some((address) => !publicIp(address))) throw new WebsiteHold("The source does not resolve exclusively to supported public IPv4 addresses.");
    return addresses[0];
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

class WebsiteHold extends Error {}

function fetchHtml(url: URL, address: string, signal: AbortSignal): Promise<Buffer> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: "GET", family: 4, agent: false, signal,
      headers: { accept: "text/html", "accept-encoding": "identity", "user-agent": "Rubric-Evidence/2" },
      // Pin the actual TLS connection to the DNS address checked above. Node
      // still uses the sealed hostname for TLS certificate verification.
      lookup: (_hostname, _options, done) => done(null, address, 4),
    }, (response) => {
      const fail = (message: string) => { reject(new WebsiteHold(message)); response.destroy(); };
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400) return fail("The sealed website redirected the request.");
      if (status !== 200) return fail(`The sealed website returned HTTP ${status}.`);
      const contentType = response.headers["content-type"] ?? "";
      const encoding = response.headers["content-encoding"];
      const charset = /;\s*charset\s*=\s*"?([^\s";]+)/i.exec(contentType)?.[1]?.toLowerCase();
      if (!/^text\/html(?:\s*;|$)/i.test(contentType) || (charset && charset !== "utf-8") || (encoding && encoding.toLowerCase() !== "identity")) {
        return fail("The response is not supported uncompressed UTF-8 HTML.");
      }
      if (Number(response.headers["content-length"]) > MAX_WEBSITE_BYTES) return fail("The HTML response exceeds 65,536 bytes.");
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_WEBSITE_BYTES) return fail("The HTML response exceeds 65,536 bytes.");
        chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("aborted", () => reject(new WebsiteHold("The website interrupted the response.")));
      response.on("end", () => resolve(Buffer.concat(chunks, size)));
    });
    req.on("error", reject);
    req.end();
  });
}

function firstElement(parent: DefaultTreeAdapterTypes.ParentNode, tagName: string) {
  return parent.childNodes.find((child): child is DefaultTreeAdapterTypes.Element => "tagName" in child && child.tagName === tagName);
}

export async function observeWebsite(input: string): Promise<
  { ok: true; title: string; sha256: string; retrievedAt: string } | { ok: false; reason: string }
> {
  const url = publicWebsiteUrl(input);
  if (!url) return { ok: false, reason: "The source URL is outside the public HTTPS website policy." };
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const address = await findPublicIp(url.hostname, signal);
    const bytes = await fetchHtml(url, address, signal);
    const html = firstElement(parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), "html");
    const head = html && firstElement(html, "head");
    const titleElement = head && firstElement(head, "title");
    const title = normalizeText(titleElement?.childNodes.map((child) => "value" in child ? child.value : "").join("") ?? "");
    if (title.length > 240) return { ok: false, reason: "The page title exceeds the supported observation length." };
    return { ok: true, title, sha256: toHex(sha256(bytes)), retrievedAt: new Date().toISOString() };
  } catch (error) {
    return { ok: false, reason: error instanceof WebsiteHold ? error.message : "The website could not be safely retrieved within the request limits." };
  }
}
