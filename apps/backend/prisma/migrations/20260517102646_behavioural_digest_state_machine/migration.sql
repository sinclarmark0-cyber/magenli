-- Behavioural digest state machine. SQLite requires one ADD COLUMN per statement.
ALTER TABLE "BehavioralAlert" ADD COLUMN "digestClaimedAt" DATETIME;
ALTER TABLE "BehavioralAlert" ADD COLUMN "digestSentAt" DATETIME;

-- Backfill: existing rows that were already in a digest are terminal-sent.
UPDATE "BehavioralAlert"
   SET "digestSentAt"    = CURRENT_TIMESTAMP,
       "digestClaimedAt" = CURRENT_TIMESTAMP
 WHERE "reportedInDigest" = 1;

ALTER TABLE "BehavioralAlert" DROP COLUMN "reportedInDigest";

CREATE INDEX "BehavioralAlert_accountId_digestClaimedAt_digestSentAt_idx"
  ON "BehavioralAlert" ("accountId", "digestClaimedAt", "digestSentAt");
