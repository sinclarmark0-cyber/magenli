-- Mirror the backend BehavioralAlert trigger columns so the worker can
-- read/write the same fields when running scheduled or event-triggered
-- behavioral analyses.
ALTER TABLE "BehavioralAlert" ADD COLUMN "triggeredBy" TEXT;
ALTER TABLE "BehavioralAlert" ADD COLUMN "triggeringMessageId" TEXT;
ALTER TABLE "BehavioralAlert" ADD COLUMN "triggeringConfidence" REAL;
CREATE INDEX "BehavioralAlert_triggeredBy_idx" ON "BehavioralAlert"("triggeredBy");
