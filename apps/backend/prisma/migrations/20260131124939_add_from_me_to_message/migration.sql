-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "whatsappMessageId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "chatName" TEXT,
    "chatType" TEXT,
    "senderId" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "timestamp" DATETIME NOT NULL,
    "type" TEXT NOT NULL,
    "content" TEXT,
    "mediaUrl" TEXT,
    "mediaKey" TEXT,
    "hasMedia" BOOLEAN NOT NULL,
    "isAnalyzed" BOOLEAN NOT NULL DEFAULT false,
    "fromMe" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    CONSTRAINT "Message_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Message_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Message" ("accountId", "chatId", "chatName", "chatType", "content", "createdAt", "hasMedia", "id", "isAnalyzed", "mediaKey", "mediaUrl", "senderId", "senderName", "timestamp", "type", "updatedAt", "userId", "whatsappMessageId") SELECT "accountId", "chatId", "chatName", "chatType", "content", "createdAt", "hasMedia", "id", "isAnalyzed", "mediaKey", "mediaUrl", "senderId", "senderName", "timestamp", "type", "updatedAt", "userId", "whatsappMessageId" FROM "Message";
DROP TABLE "Message";
ALTER TABLE "new_Message" RENAME TO "Message";
CREATE INDEX "Message_userId_idx" ON "Message"("userId");
CREATE INDEX "Message_accountId_idx" ON "Message"("accountId");
CREATE INDEX "Message_accountId_type_idx" ON "Message"("accountId", "type");
CREATE INDEX "Message_accountId_chatId_timestamp_idx" ON "Message"("accountId", "chatId", "timestamp");
CREATE INDEX "Message_accountId_isAnalyzed_idx" ON "Message"("accountId", "isAnalyzed");
CREATE INDEX "Message_whatsappMessageId_idx" ON "Message"("whatsappMessageId");
CREATE UNIQUE INDEX "Message_accountId_whatsappMessageId_key" ON "Message"("accountId", "whatsappMessageId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
