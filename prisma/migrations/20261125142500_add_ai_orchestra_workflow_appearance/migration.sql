ALTER TABLE "AiOrchestraWorkflow"
    ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'workflow',
    ADD COLUMN "icon" TEXT NOT NULL DEFAULT 'bot';

UPDATE "AiOrchestraWorkflow" SET "kind" = 'chatflow' WHERE "id" = 'default';
