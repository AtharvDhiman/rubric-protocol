import { afterEach, describe, expect, it, vi } from "vitest";
import { sendWebhook, settlementEvent, verifyWebhookSignature, webhookDestination, webhookSignature } from "./webhook";

afterEach(() => vi.unstubAllGlobals());

const secret = "fixture-only-32-characters-long-secret";
const destination = webhookDestination("https://example.org/hooks");
const now = new Date("2026-12-08T16:00:00Z");
const event = settlementEvent({ id: "task", state: "SETTLED", txSettle: "confirmed-transaction", verdictReasoningHash: "reasoning" }, "devnet", destination.subscriber);

describe("signed settlement delivery", () => {
  it("authenticates the exact bytes and retry timestamps", () => {
    const seconds = String(now.getTime() / 1000);
    const signature = webhookSignature(secret, seconds, event.body);
    expect(verifyWebhookSignature(secret, seconds, event.body, signature, now.getTime())).toBe(true);
    expect(verifyWebhookSignature(secret, seconds, event.body + " ", signature, now.getTime())).toBe(false);
    expect(verifyWebhookSignature(secret, seconds, event.body, signature, now.getTime() + 301_000)).toBe(false);
    expect(verifyWebhookSignature(secret, seconds, event.body, "zzz", now.getTime())).toBe(false);
  });

  it("keeps one event ID across retries and records the HTTP status", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetcher);
    expect(await sendWebhook(destination.url, secret, event, now)).toEqual({ ok: false, status: 503 });
    expect(await sendWebhook(destination.url, secret, event, new Date(now.getTime() + 60_000))).toEqual({ ok: true, status: 204 });
    const [first, second] = fetcher.mock.calls.map((call) => call[1]);
    expect([first.body, second.body]).toEqual([event.body, event.body]);
    expect(first.headers["rubric-event-id"]).toEqual(second.headers["rubric-event-id"]);
    expect(first.headers["rubric-signature"]).not.toEqual(second.headers["rubric-signature"]);
    expect(first.redirect).toBe("error");
  });

  it("handles a timeout or redirect as a failed attempt and refuses insecure destinations", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fixture redirect")));
    expect(await sendWebhook(destination.url, secret, event, now)).toEqual({ ok: false, status: null });
    expect(() => webhookDestination("http://example.org")).toThrow();
    expect(() => webhookDestination("https://user:pass@example.org")).toThrow();
  });
});
