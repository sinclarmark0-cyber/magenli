-- CreateTable
CREATE TABLE "TimelineSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "contactJid" TEXT NOT NULL,
    "contactName" TEXT,
    "date" DATETIME NOT NULL,
    "messageCount" INTEGER NOT NULL DEFAULT 0,
    "detectionCount" INTEGER NOT NULL DEFAULT 0,
    "avgConfidence" REAL,
    "riskScore" REAL NOT NULL DEFAULT 0,
    "sentiment" REAL,
    "topics" TEXT NOT NULL DEFAULT '[]',
    "patterns" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TimelineSnapshot_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TimelineAnomaly" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "contactJid" TEXT NOT NULL,
    "contactName" TEXT,
    "detectedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anomalyType" TEXT NOT NULL,
    "severity" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "evidenceIds" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'active',
    "acknowledgedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TimelineAnomaly_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "TimelineSnapshot_accountId_chatId_date_idx" ON "TimelineSnapshot"("accountId", "chatId", "date");

-- CreateIndex
CREATE INDEX "TimelineSnapshot_accountId_riskScore_idx" ON "TimelineSnapshot"("accountId", "riskScore");

-- CreateIndex
CREATE INDEX "TimelineSnapshot_accountId_date_idx" ON "TimelineSnapshot"("accountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TimelineSnapshot_accountId_chatId_date_key" ON "TimelineSnapshot"("accountId", "chatId", "date");

-- CreateIndex
CREATE INDEX "TimelineAnomaly_accountId_chatId_detectedAt_idx" ON "TimelineAnomaly"("accountId", "chatId", "detectedAt");

-- CreateIndex
CREATE INDEX "TimelineAnomaly_accountId_status_idx" ON "TimelineAnomaly"("accountId", "status");

-- CreateIndex
CREATE INDEX "TimelineAnomaly_accountId_detectedAt_idx" ON "TimelineAnomaly"("accountId", "detectedAt");
