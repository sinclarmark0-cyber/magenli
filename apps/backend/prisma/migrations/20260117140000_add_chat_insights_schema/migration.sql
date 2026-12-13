-- Create ChatInsights table
CREATE TABLE IF NOT EXISTS "ChatInsights" (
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
    FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    PRIMARY KEY ("accountId", "chatId")
);

-- Create indexes for ChatInsights
CREATE INDEX IF NOT EXISTS "ChatInsights_accountId_chatId_key" ON "ChatInsights"("accountId", "chatId");
CREATE INDEX IF NOT EXISTS "ChatInsights_accountId_chatType_lastAnalyzed_idx" ON "ChatInsights"("accountId", "chatType", "lastAnalyzed");

-- Add new columns to AppConfig
ALTER TABLE "AppConfig" ADD COLUMN "enableChatInsights" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AppConfig" ADD COLUMN "chatInsightsSchedule" TEXT NOT NULL DEFAULT 'daily';
ALTER TABLE "AppConfig" ADD COLUMN "maxHistoryMessages" INTEGER NOT NULL DEFAULT 300;

-- Add chatType column to Message table
ALTER TABLE "Message" ADD COLUMN "chatType" TEXT;
