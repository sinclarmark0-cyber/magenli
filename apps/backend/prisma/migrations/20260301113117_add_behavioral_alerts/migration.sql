-- CreateTable
CREATE TABLE "BehavioralAlert" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "contactJid" TEXT NOT NULL,
    "contactName" TEXT,
    "pattern" TEXT NOT NULL,
    "severity" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "overallRisk" TEXT NOT NULL,
    "timeframeStart" DATETIME NOT NULL,
    "timeframeEnd" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "acknowledgedAt" DATETIME,
    "reportedInDigest" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BehavioralAlert_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AppConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "alertRecipient" TEXT,
    "alertEmail" TEXT,
    "confidenceThreshold" INTEGER NOT NULL DEFAULT 70,
    "enabledCategories" TEXT NOT NULL,
    "maxForwardsPerHour" INTEGER NOT NULL DEFAULT 10,
    "contextMessageCount" INTEGER NOT NULL DEFAULT 20,
    "retentionDays" INTEGER NOT NULL DEFAULT 30,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "forwardVideos" BOOLEAN NOT NULL DEFAULT false,
    "autoDeleteHarmful" BOOLEAN NOT NULL DEFAULT false,
    "autoDeleteThreshold" INTEGER NOT NULL DEFAULT 85,
    "gmailSenderEmail" TEXT,
    "gmailAppPasswordEnc" TEXT,
    "useGmailSender" BOOLEAN NOT NULL DEFAULT false,
    "notifyOnWhatsappDisconnect" BOOLEAN NOT NULL DEFAULT true,
    "privacyMode" BOOLEAN NOT NULL DEFAULT false,
    "excludedContacts" TEXT NOT NULL DEFAULT '[]',
    "excludedGroups" TEXT NOT NULL DEFAULT '[]',
    "skipChannels" BOOLEAN NOT NULL DEFAULT true,
    "enableChatInsights" BOOLEAN NOT NULL DEFAULT false,
    "chatInsightsSchedule" TEXT NOT NULL DEFAULT 'daily',
    "maxHistoryMessages" INTEGER NOT NULL DEFAULT 300,
    "enableEmailAlerts" BOOLEAN NOT NULL DEFAULT true,
    "enablePushAlerts" BOOLEAN NOT NULL DEFAULT true,
    "openrouterApiKeyEnc" TEXT,
    "sonioxApiKeyEnc" TEXT,
    "openrouterApiKeySet" BOOLEAN NOT NULL DEFAULT false,
    "sonioxApiKeySet" BOOLEAN NOT NULL DEFAULT false,
    "openrouterTextModel" TEXT,
    "openrouterVisionModel" TEXT,
    "enableBehavioralAlerts" BOOLEAN NOT NULL DEFAULT false,
    "behavioralAlertSchedule" TEXT NOT NULL DEFAULT 'daily',
    "behavioralAlertMinMessages" INTEGER NOT NULL DEFAULT 20,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "AppConfig_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_AppConfig" ("accountId", "alertEmail", "alertRecipient", "autoDeleteHarmful", "autoDeleteThreshold", "chatInsightsSchedule", "confidenceThreshold", "contextMessageCount", "createdAt", "enableChatInsights", "enableEmailAlerts", "enablePushAlerts", "enabledCategories", "excludedContacts", "excludedGroups", "forwardVideos", "gmailAppPasswordEnc", "gmailSenderEmail", "id", "maxForwardsPerHour", "maxHistoryMessages", "notifyOnWhatsappDisconnect", "openrouterApiKeyEnc", "openrouterApiKeySet", "openrouterTextModel", "openrouterVisionModel", "privacyMode", "retentionDays", "skipChannels", "sonioxApiKeyEnc", "sonioxApiKeySet", "updatedAt", "useGmailSender") SELECT "accountId", "alertEmail", "alertRecipient", "autoDeleteHarmful", "autoDeleteThreshold", "chatInsightsSchedule", "confidenceThreshold", "contextMessageCount", "createdAt", "enableChatInsights", "enableEmailAlerts", "enablePushAlerts", "enabledCategories", "excludedContacts", "excludedGroups", "forwardVideos", "gmailAppPasswordEnc", "gmailSenderEmail", "id", "maxForwardsPerHour", "maxHistoryMessages", "notifyOnWhatsappDisconnect", "openrouterApiKeyEnc", "openrouterApiKeySet", "openrouterTextModel", "openrouterVisionModel", "privacyMode", "retentionDays", "skipChannels", "sonioxApiKeyEnc", "sonioxApiKeySet", "updatedAt", "useGmailSender" FROM "AppConfig";
DROP TABLE "AppConfig";
ALTER TABLE "new_AppConfig" RENAME TO "AppConfig";
CREATE UNIQUE INDEX "AppConfig_accountId_key" ON "AppConfig"("accountId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "BehavioralAlert_accountId_status_idx" ON "BehavioralAlert"("accountId", "status");

-- CreateIndex
CREATE INDEX "BehavioralAlert_accountId_createdAt_idx" ON "BehavioralAlert"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "BehavioralAlert_accountId_severity_idx" ON "BehavioralAlert"("accountId", "severity");

-- CreateIndex
CREATE UNIQUE INDEX "BehavioralAlert_accountId_chatId_pattern_key" ON "BehavioralAlert"("accountId", "chatId", "pattern");
