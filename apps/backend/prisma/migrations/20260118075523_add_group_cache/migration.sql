/*
  Warnings:

  - The primary key for the `ChatInsights` table will be changed. If it partially fails, the table could be left without primary key constraint.

*/
-- CreateTable
CREATE TABLE "GroupCache" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "groupJid" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ChatInsights" (
    "accountId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "chatType" TEXT,
    "sentimentScore" REAL,
    "positiveCount" INTEGER,
    "neutralCount" INTEGER,
    "negativeCount" INTEGER,
    "sentimentTrend" TEXT,
    "topics" TEXT,
    "topicCount" INTEGER,
    "relationshipType" TEXT,
    "communicationPattern" TEXT,
    "avgResponseTime" REAL,
    "messageBalance" TEXT,
    "relationshipNote" TEXT,
    "language" TEXT,
    "lastUpdated" DATETIME,
    "lastAnalyzed" DATETIME,
    CONSTRAINT "ChatInsights_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ChatInsights" ("accountId", "avgResponseTime", "chatId", "chatType", "communicationPattern", "language", "lastAnalyzed", "lastUpdated", "messageBalance", "negativeCount", "neutralCount", "positiveCount", "relationshipNote", "relationshipType", "sentimentScore", "sentimentTrend", "topicCount", "topics") SELECT "accountId", "avgResponseTime", "chatId", "chatType", "communicationPattern", "language", "lastAnalyzed", "lastUpdated", "messageBalance", "negativeCount", "neutralCount", "positiveCount", "relationshipNote", "relationshipType", "sentimentScore", "sentimentTrend", "topicCount", "topics" FROM "ChatInsights";
DROP TABLE "ChatInsights";
ALTER TABLE "new_ChatInsights" RENAME TO "ChatInsights";
CREATE INDEX "ChatInsights_accountId_chatType_lastAnalyzed_idx" ON "ChatInsights"("accountId", "chatType", "lastAnalyzed");
CREATE UNIQUE INDEX "ChatInsights_accountId_chatId_key" ON "ChatInsights"("accountId", "chatId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "GroupCache_accountId_idx" ON "GroupCache"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupCache_accountId_groupJid_key" ON "GroupCache"("accountId", "groupJid");
