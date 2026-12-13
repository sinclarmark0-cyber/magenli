-- CreateTable
CREATE TABLE "ConversationSummary" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "messageCount" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ConversationSummary_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ConversationSummary_accountId_chatId_language_createdAt_idx" ON "ConversationSummary"("accountId", "chatId", "language", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConversationSummary_accountId_chatId_language_messageCount_key" ON "ConversationSummary"("accountId", "chatId", "language", "messageCount");
