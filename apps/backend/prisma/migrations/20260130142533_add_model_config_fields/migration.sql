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
    "enableChatInsights" BOOLEAN NOT NULL DEFAULT false,
    "chatInsightsSchedule" TEXT NOT NULL DEFAULT 'daily',
    "maxHistoryMessages" INTEGER NOT NULL DEFAULT 300,
    "openrouterApiKeyEnc" TEXT,
    "sonioxApiKeyEnc" TEXT,
    "openrouterApiKeySet" BOOLEAN NOT NULL DEFAULT false,
    "sonioxApiKeySet" BOOLEAN NOT NULL DEFAULT false,
    "openrouterTextModel" TEXT,
    "openrouterVisionModel" TEXT,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "AppConfig_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_AppConfig" ("accountId", "alertEmail", "alertRecipient", "autoDeleteHarmful", "autoDeleteThreshold", "chatInsightsSchedule", "confidenceThreshold", "contextMessageCount", "createdAt", "enableChatInsights", "enabledCategories", "excludedContacts", "excludedGroups", "forwardVideos", "gmailAppPasswordEnc", "gmailSenderEmail", "id", "maxForwardsPerHour", "maxHistoryMessages", "notifyOnWhatsappDisconnect", "privacyMode", "retentionDays", "updatedAt", "useGmailSender") SELECT "accountId", "alertEmail", "alertRecipient", "autoDeleteHarmful", "autoDeleteThreshold", "chatInsightsSchedule", "confidenceThreshold", "contextMessageCount", "createdAt", "enableChatInsights", "enabledCategories", "excludedContacts", "excludedGroups", "forwardVideos", "gmailAppPasswordEnc", "gmailSenderEmail", "id", "maxForwardsPerHour", "maxHistoryMessages", "notifyOnWhatsappDisconnect", "privacyMode", "retentionDays", "updatedAt", "useGmailSender" FROM "AppConfig";
DROP TABLE "AppConfig";
ALTER TABLE "new_AppConfig" RENAME TO "AppConfig";
CREATE UNIQUE INDEX "AppConfig_accountId_key" ON "AppConfig"("accountId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
