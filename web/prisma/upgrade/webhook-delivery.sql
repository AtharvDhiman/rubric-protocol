CREATE TABLE IF NOT EXISTS "WebhookDelivery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "subscriber" TEXT NOT NULL,
    "taskId" TEXT NOT NULL REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "body" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "lastHttpStatus" INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS "WebhookDelivery_subscriber_taskId_key" ON "WebhookDelivery"("subscriber", "taskId");
CREATE INDEX IF NOT EXISTS "WebhookDelivery_subscriber_deliveredAt_nextAttemptAt_idx" ON "WebhookDelivery"("subscriber", "deliveredAt", "nextAttemptAt");
