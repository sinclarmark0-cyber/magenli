-- Add promptVersion columns to track which prompt template produced each AI-driven row.
-- Nullable: pre-existing rows have no recorded version.

ALTER TABLE "Detection" ADD COLUMN "promptVersion" TEXT;
ALTER TABLE "ChatInsights" ADD COLUMN "promptVersion" TEXT;
ALTER TABLE "BehavioralAlert" ADD COLUMN "promptVersion" TEXT;
