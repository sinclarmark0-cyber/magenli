-- Subscription: per-family subscription row, one per User.
-- Plan values: "TRIAL" | "SINGLE_KID" | "FAMILY" | "PREMIUM"
-- Status values: "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED" | "EXPIRED"
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'TRIALING',
    "litellmKeyId" TEXT,
    "litellmVirtualKeyEnc" TEXT,
    "maxBudgetUsd" REAL NOT NULL,
    "budgetResetAt" DATETIME NOT NULL,
    "externalCustomerId" TEXT,
    "externalSubId" TEXT,
    "currentPeriodEnd" DATETIME,
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "monitoringPaused" BOOLEAN NOT NULL DEFAULT false,
    "pausedAt" DATETIME,
    "pausedReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Subscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Subscription_userId_key" ON "Subscription"("userId");
CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");
CREATE INDEX "Subscription_currentPeriodEnd_idx" ON "Subscription"("currentPeriodEnd");
CREATE INDEX "Subscription_monitoringPaused_idx" ON "Subscription"("monitoringPaused");

-- BehavioralAlert: add trigger-provenance columns so the UI can show
-- "triggered by message X" and behavioral scheduling can dedupe between
-- weekly schedule and event-triggered runs.
ALTER TABLE "BehavioralAlert" ADD COLUMN "triggeredBy" TEXT;
ALTER TABLE "BehavioralAlert" ADD COLUMN "triggeringMessageId" TEXT;
ALTER TABLE "BehavioralAlert" ADD COLUMN "triggeringConfidence" REAL;
CREATE INDEX "BehavioralAlert_triggeredBy_idx" ON "BehavioralAlert"("triggeredBy");
