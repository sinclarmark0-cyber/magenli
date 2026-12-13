-- LiteLLM admin is now owned by an external service. The per-tenant backend no
-- longer holds the master key, no longer creates/updates/deletes virtual keys,
-- and no longer mirrors plan/budget state locally. Drop the Subscription table
-- and replace it with a tiny singleton row the worker uses to drive the PWA's
-- "limit hit" banner from its own 429/200 observations.

DROP INDEX IF EXISTS "Subscription_monitoringPaused_idx";
DROP INDEX IF EXISTS "Subscription_currentPeriodEnd_idx";
DROP INDEX IF EXISTS "Subscription_status_idx";
DROP INDEX IF EXISTS "Subscription_userId_key";
DROP TABLE IF EXISTS "Subscription";

-- DB-level singleton invariant: id is constrained to 1 so SQLite's ROWID
-- alias cannot silently auto-assign a second row that the proxy's
-- findUnique({ where: { id: 1 } }) would never see.
CREATE TABLE "BudgetState" (
    "id" INTEGER NOT NULL PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
    "overBudget" BOOLEAN NOT NULL DEFAULT false,
    "changedAt" DATETIME NOT NULL,
    "lastReason" TEXT
);
