/*
  Warnings:

  - You are about to drop the column `userId` on the `AppConfig` table. All the data in the column will be lost.
  - You are about to drop the column `userId` on the `WhatsAppSession` table. All the data in the column will be lost.
  - Added the required column `accountId` to the `AppConfig` table without a default value. This is not possible if the table is not empty.
  - Added the required column `accountId` to the `Detection` table without a default value. This is not possible if the table is not empty.
  - Added the required column `accountId` to the `ForwardLog` table without a default value. This is not possible if the table is not empty.
  - Added the required column `accountId` to the `Message` table without a default value. This is not possible if the table is not empty.
  - Added the required column `accountId` to the `VideoForward` table without a default value. This is not possible if the table is not empty.
  - Added the required column `accountId` to the `WhatsAppSession` table without a default value. This is not possible if the table is not empty.

*/
-- CreateTable
CREATE TABLE "WhatsAppAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneNumber" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WhatsAppAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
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
    "forwardVideos" BOOLEAN NOT NULL DEFAULT true,
    "autoDeleteHarmful" BOOLEAN NOT NULL DEFAULT false,
    "autoDeleteThreshold" INTEGER NOT NULL DEFAULT 85,
    "gmailSenderEmail" TEXT,
    "gmailAppPasswordEnc" TEXT,
    "useGmailSender" BOOLEAN NOT NULL DEFAULT false,
    "notifyOnWhatsappDisconnect" BOOLEAN NOT NULL DEFAULT true,
    "privacyMode" BOOLEAN NOT NULL DEFAULT false,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "AppConfig_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_AppConfig" ("alertEmail", "alertRecipient", "autoDeleteHarmful", "autoDeleteThreshold", "confidenceThreshold", "contextMessageCount", "createdAt", "enabledCategories", "forwardVideos", "gmailAppPasswordEnc", "gmailSenderEmail", "id", "maxForwardsPerHour", "notifyOnWhatsappDisconnect", "retentionDays", "updatedAt", "useGmailSender") SELECT "alertEmail", "alertRecipient", "autoDeleteHarmful", "autoDeleteThreshold", "confidenceThreshold", "contextMessageCount", "createdAt", "enabledCategories", "forwardVideos", "gmailAppPasswordEnc", "gmailSenderEmail", "id", "maxForwardsPerHour", "notifyOnWhatsappDisconnect", "retentionDays", "updatedAt", "useGmailSender" FROM "AppConfig";
DROP TABLE "AppConfig";
ALTER TABLE "new_AppConfig" RENAME TO "AppConfig";
CREATE UNIQUE INDEX "AppConfig_accountId_key" ON "AppConfig"("accountId");
CREATE TABLE "new_Detection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "confidence" INTEGER NOT NULL,
    "reasoning" TEXT NOT NULL,
    "contextMessages" TEXT NOT NULL,
    "isForwarded" BOOLEAN NOT NULL DEFAULT false,
    "forwardedAt" DATETIME,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" DATETIME,
    "userFeedback" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "Detection_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Detection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Detection_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Detection" ("category", "confidence", "contextMessages", "createdAt", "deletedAt", "forwardedAt", "id", "isDeleted", "isForwarded", "messageId", "reasoning", "userFeedback", "userId") SELECT "category", "confidence", "contextMessages", "createdAt", "deletedAt", "forwardedAt", "id", "isDeleted", "isForwarded", "messageId", "reasoning", "userFeedback", "userId" FROM "Detection";
DROP TABLE "Detection";
ALTER TABLE "new_Detection" RENAME TO "Detection";
CREATE UNIQUE INDEX "Detection_messageId_key" ON "Detection"("messageId");
CREATE INDEX "Detection_userId_idx" ON "Detection"("userId");
CREATE INDEX "Detection_accountId_idx" ON "Detection"("accountId");
CREATE INDEX "Detection_accountId_category_idx" ON "Detection"("accountId", "category");
CREATE INDEX "Detection_accountId_createdAt_idx" ON "Detection"("accountId", "createdAt");
CREATE INDEX "Detection_accountId_isDeleted_idx" ON "Detection"("accountId", "isDeleted");
CREATE TABLE "new_ForwardLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "ForwardLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ForwardLog_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ForwardLog" ("chatId", "id", "timestamp", "userId") SELECT "chatId", "id", "timestamp", "userId" FROM "ForwardLog";
DROP TABLE "ForwardLog";
ALTER TABLE "new_ForwardLog" RENAME TO "ForwardLog";
CREATE INDEX "ForwardLog_userId_chatId_timestamp_idx" ON "ForwardLog"("userId", "chatId", "timestamp");
CREATE INDEX "ForwardLog_accountId_chatId_timestamp_idx" ON "ForwardLog"("accountId", "chatId", "timestamp");
CREATE TABLE "new_Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "whatsappMessageId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "chatName" TEXT,
    "senderId" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "timestamp" DATETIME NOT NULL,
    "type" TEXT NOT NULL,
    "content" TEXT,
    "mediaUrl" TEXT,
    "mediaKey" TEXT,
    "hasMedia" BOOLEAN NOT NULL,
    "isAnalyzed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "Message_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Message_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Message" ("chatId", "chatName", "content", "createdAt", "hasMedia", "id", "isAnalyzed", "mediaKey", "mediaUrl", "senderId", "senderName", "timestamp", "type", "updatedAt", "userId", "whatsappMessageId") SELECT "chatId", "chatName", "content", "createdAt", "hasMedia", "id", "isAnalyzed", "mediaKey", "mediaUrl", "senderId", "senderName", "timestamp", "type", "updatedAt", "userId", "whatsappMessageId" FROM "Message";
DROP TABLE "Message";
ALTER TABLE "new_Message" RENAME TO "Message";
CREATE INDEX "Message_userId_idx" ON "Message"("userId");
CREATE INDEX "Message_accountId_idx" ON "Message"("accountId");
CREATE INDEX "Message_accountId_type_idx" ON "Message"("accountId", "type");
CREATE INDEX "Message_accountId_chatId_timestamp_idx" ON "Message"("accountId", "chatId", "timestamp");
CREATE INDEX "Message_accountId_isAnalyzed_idx" ON "Message"("accountId", "isAnalyzed");
CREATE INDEX "Message_whatsappMessageId_idx" ON "Message"("whatsappMessageId");
CREATE UNIQUE INDEX "Message_accountId_whatsappMessageId_key" ON "Message"("accountId", "whatsappMessageId");
CREATE TABLE "new_VideoForward" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "forwardedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "VideoForward_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VideoForward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VideoForward_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_VideoForward" ("chatId", "forwardedAt", "id", "messageId", "userId") SELECT "chatId", "forwardedAt", "id", "messageId", "userId" FROM "VideoForward";
DROP TABLE "VideoForward";
ALTER TABLE "new_VideoForward" RENAME TO "VideoForward";
CREATE UNIQUE INDEX "VideoForward_messageId_key" ON "VideoForward"("messageId");
CREATE INDEX "VideoForward_userId_chatId_forwardedAt_idx" ON "VideoForward"("userId", "chatId", "forwardedAt");
CREATE INDEX "VideoForward_accountId_chatId_forwardedAt_idx" ON "VideoForward"("accountId", "chatId", "forwardedAt");
CREATE TABLE "new_WhatsAppSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionData" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "WhatsAppSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_WhatsAppSession" ("createdAt", "id", "isActive", "sessionData", "updatedAt") SELECT "createdAt", "id", "isActive", "sessionData", "updatedAt" FROM "WhatsAppSession";
DROP TABLE "WhatsAppSession";
ALTER TABLE "new_WhatsAppSession" RENAME TO "WhatsAppSession";
CREATE UNIQUE INDEX "WhatsAppSession_accountId_key" ON "WhatsAppSession"("accountId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "WhatsAppAccount_userId_idx" ON "WhatsAppAccount"("userId");

-- CreateIndex
CREATE INDEX "WhatsAppAccount_userId_isActive_idx" ON "WhatsAppAccount"("userId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppAccount_userId_name_key" ON "WhatsAppAccount"("userId", "name");
