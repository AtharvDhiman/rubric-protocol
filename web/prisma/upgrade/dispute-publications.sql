CREATE TABLE IF NOT EXISTS "DisputePublication" (
    "taskId" TEXT NOT NULL REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "kind" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    CONSTRAINT "DisputePublication_pkey" PRIMARY KEY ("taskId", "kind", "hash")
);
