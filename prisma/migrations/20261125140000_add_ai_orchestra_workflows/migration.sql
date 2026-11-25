CREATE TABLE "AiOrchestraWorkflow" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "createdBy" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{"scenarios":[]}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiOrchestraWorkflow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiOrchestraWorkflow_updatedAt_idx" ON "AiOrchestraWorkflow"("updatedAt");
