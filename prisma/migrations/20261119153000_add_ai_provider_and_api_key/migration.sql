ALTER TABLE "AiConfiguration"
  ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'ollama',
  ADD COLUMN "apiKey" TEXT;
