-- Recreate BudgetState dropped by 20261105190000_drop_budget_state; the worker
-- and backend still read and write the singleton row for the budget banner.

CREATE TABLE "BudgetState" (
    "id" INTEGER NOT NULL PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
    "overBudget" BOOLEAN NOT NULL DEFAULT false,
    "changedAt" DATETIME NOT NULL,
    "lastReason" TEXT
);
