-- CreateTable
CREATE TABLE "UserInsightsCache" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "accountId" TEXT,
    "language" TEXT NOT NULL DEFAULT 'English',
    "insightsData" TEXT NOT NULL,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "periodDays" INTEGER NOT NULL DEFAULT 5,
    "lastUpdated" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "email" TEXT,
    "password" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "accountLockedUntil" DATETIME,
    "lastFailedLoginAt" DATETIME
);
INSERT INTO "new_User" ("accountLockedUntil", "createdAt", "email", "failedLoginAttempts", "id", "lastFailedLoginAt", "password", "updatedAt", "username") SELECT "accountLockedUntil", "createdAt", "email", "failedLoginAttempts", "id", "lastFailedLoginAt", "password", "updatedAt", "username" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "User_accountLockedUntil_idx" ON "User"("accountLockedUntil");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "UserInsightsCache_userId_accountId_lastUpdated_idx" ON "UserInsightsCache"("userId", "accountId", "lastUpdated");

-- CreateIndex
CREATE UNIQUE INDEX "UserInsightsCache_userId_accountId_language_key" ON "UserInsightsCache"("userId", "accountId", "language");
