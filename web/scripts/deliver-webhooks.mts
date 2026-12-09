import { prisma } from "../lib/db";
import { solanaCluster } from "../lib/env";
import { withoutSamples } from "../lib/sample-data";
import { MAX_WEBHOOK_ATTEMPTS, sendWebhook, settlementEvent, webhookDestination } from "../lib/webhook";

const limit = 20;

async function main() {
  const endpoint = process.env.RUBRIC_WEBHOOK_ENDPOINT;
  const secret = process.env.RUBRIC_WEBHOOK_SECRET;
  const start = new Date(process.env.RUBRIC_WEBHOOK_FROM ?? "");
  if (!endpoint || !secret || secret.length < 32 || !Number.isFinite(start.getTime())) throw new Error("Configure a webhook endpoint, secret and start time.");
  const { url, subscriber } = webhookDestination(endpoint);
  const cluster = solanaCluster();
  const where = { subscriber, deliveredAt: null };
  if (process.argv.includes("--status")) {
    const [pending, exhausted, delivered] = await Promise.all([
      prisma.webhookDelivery.count({ where: { ...where, attempts: { lt: MAX_WEBHOOK_ATTEMPTS } } }),
      prisma.webhookDelivery.count({ where: { ...where, attempts: { gte: MAX_WEBHOOK_ATTEMPTS }, nextAttemptAt: { lte: new Date() } } }),
      prisma.webhookDelivery.count({ where: { subscriber, deliveredAt: { not: null } } }),
    ]);
    console.log(JSON.stringify({ pending, exhausted, delivered }));
    return;
  }

  // Rescan indexed terminal records. The unique task/subscriber constraint makes
  // discovery idempotent even if the process is stopped after a payment settles.
  const tasks = await prisma.task.findMany({
    where: withoutSamples({
      state: { in: ["SETTLED", "REFUNDED"] }, txSettle: { not: null }, updatedAt: { gte: start },
      webhookDeliveries: { none: { subscriber } },
    }, true),
    select: { id: true, state: true, txSettle: true, verdictReasoningHash: true },
    orderBy: { updatedAt: "asc" }, take: limit,
  });
  const events = tasks.flatMap(({ state, txSettle, ...task }) =>
    (state === "SETTLED" || state === "REFUNDED") && txSettle ? [settlementEvent({ ...task, state, txSettle }, cluster, subscriber)] : []);
  if (events.length) await prisma.webhookDelivery.createMany({ data: events, skipDuplicates: true });

  const due = await prisma.webhookDelivery.findMany({
    where: { ...where, attempts: { lt: MAX_WEBHOOK_ATTEMPTS }, nextAttemptAt: { lte: new Date() } },
    orderBy: { nextAttemptAt: "asc" }, take: limit,
  });
  let delivered = 0;
  let failed = 0;
  for (const event of due) {
    const now = new Date();
    const attempt = event.attempts + 1;
    const owned = await prisma.webhookDelivery.updateMany({
      where: { id: event.id, deliveredAt: null, attempts: event.attempts, nextAttemptAt: { lte: now } },
      data: { attempts: attempt, nextAttemptAt: new Date(now.getTime() + 60_000 * 2 ** (attempt - 1)) },
    });
    if (!owned.count) continue;
    const result = await sendWebhook(url, secret, event, now);
    await prisma.webhookDelivery.updateMany({
      where: { id: event.id, attempts: attempt },
      data: { lastHttpStatus: result.status, ...(result.ok ? { deliveredAt: new Date() } : {}) },
    });
    if (result.ok) delivered++;
    else failed++;
  }
  console.log(JSON.stringify({ scanned: events.length, delivered, failed }));
}

try {
  await main();
} catch {
  console.error("Webhook worker failed. Check its HTTPS destination, secret, start time and database schema.");
  process.exitCode = 1;
} finally {
  if (process.env.DATABASE_URL) await prisma.$disconnect();
}
