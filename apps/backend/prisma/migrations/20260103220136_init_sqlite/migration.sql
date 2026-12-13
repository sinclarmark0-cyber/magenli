-- CreateTable
CREATE TABLE "ApiKey" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "service" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AppConfig" (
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
    "userId" TEXT NOT NULL,
    CONSTRAINT "AppConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Detection" (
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
    CONSTRAINT "Detection_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Detection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ForwardLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    CONSTRAINT "ForwardLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Message" (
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
    CONSTRAINT "Message_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "accountLockedUntil" DATETIME,
    "lastFailedLoginAt" DATETIME
);

-- CreateTable
CREATE TABLE "VideoForward" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "forwardedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    CONSTRAINT "VideoForward_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VideoForward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WhatsAppSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionData" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "WhatsAppSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ApiKey_service_key" ON "ApiKey"("service");

-- CreateIndex
CREATE UNIQUE INDEX "AppConfig_userId_key" ON "AppConfig"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Detection_messageId_key" ON "Detection"("messageId");

-- CreateIndex
CREATE INDEX "Detection_userId_idx" ON "Detection"("userId");

-- CreateIndex
CREATE INDEX "Detection_userId_category_idx" ON "Detection"("userId", "category");

-- CreateIndex
CREATE INDEX "Detection_userId_createdAt_idx" ON "Detection"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Detection_userId_isDeleted_idx" ON "Detection"("userId", "isDeleted");

-- CreateIndex
CREATE INDEX "ForwardLog_userId_chatId_timestamp_idx" ON "ForwardLog"("userId", "chatId", "timestamp");

-- CreateIndex
CREATE INDEX "Message_userId_idx" ON "Message"("userId");

-- CreateIndex
CREATE INDEX "Message_userId_type_idx" ON "Message"("userId", "type");

-- CreateIndex
CREATE INDEX "Message_userId_chatId_timestamp_idx" ON "Message"("userId", "chatId", "timestamp");

-- CreateIndex
CREATE INDEX "Message_userId_isAnalyzed_idx" ON "Message"("userId", "isAnalyzed");

-- CreateIndex
CREATE INDEX "Message_whatsappMessageId_idx" ON "Message"("whatsappMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "Message_userId_whatsappMessageId_key" ON "Message"("userId", "whatsappMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_accountLockedUntil_idx" ON "User"("accountLockedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "VideoForward_messageId_key" ON "VideoForward"("messageId");

-- CreateIndex
CREATE INDEX "VideoForward_userId_chatId_forwardedAt_idx" ON "VideoForward"("userId", "chatId", "forwardedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSession_userId_key" ON "WhatsAppSession"("userId");
