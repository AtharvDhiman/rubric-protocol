import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const MAX_WEBHOOK_ATTEMPTS = 8;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function webhookDestination(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error("A credential-free HTTPS webhook endpoint is required.");
  return { url, subscriber: hash(url.href) };
}

export function settlementEvent(task: { id: string; state: "SETTLED" | "REFUNDED"; txSettle: string; verdictReasoningHash: string | null }, cluster: string, subscriber: string) {
  const id = hash(`${subscriber}\n${cluster}\n${task.id}\n${task.txSettle}`);
  const type = task.state === "SETTLED" ? "task.settled" : "task.refunded";
  return {
    id, subscriber, taskId: task.id,
    body: JSON.stringify({ version: 1, id, type, cluster, taskId: task.id, signature: task.txSettle, reasoningHash: task.verdictReasoningHash }),
  };
}

export function webhookSignature(secret: string, timestamp: string, body: string) {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function verifyWebhookSignature(secret: string, timestamp: string, body: string, offered: string, now = Date.now()) {
  if (!/^[0-9]{10,12}$/.test(timestamp) || Math.abs(now - Number(timestamp) * 1000) > 300_000 || !/^[a-f0-9]{64}$/.test(offered)) return false;
  return timingSafeEqual(Buffer.from(offered, "hex"), Buffer.from(webhookSignature(secret, timestamp, body), "hex"));
}

export async function sendWebhook(url: URL, secret: string, delivery: { id: string; body: string }, now: Date) {
  const timestamp = Math.floor(now.getTime() / 1000).toString();
  try {
    const response = await fetch(url, {
      method: "POST", body: delivery.body, redirect: "error", signal: AbortSignal.timeout(5_000),
      headers: { "content-type": "application/json", "rubric-event-id": delivery.id,
        "rubric-timestamp": timestamp, "rubric-signature": webhookSignature(secret, timestamp, delivery.body) },
    });
    if (response.body) void response.body.cancel().catch(() => undefined);
    return { ok: response.ok, status: response.status };
  } catch {
    return { ok: false, status: null };
  }
}
