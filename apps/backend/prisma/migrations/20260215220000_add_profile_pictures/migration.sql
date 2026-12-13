-- CreateTable
CREATE TABLE "ProfilePicture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "jid" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "mediaKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ProfilePicture_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ProfilePicture_mediaKey_key" ON "ProfilePicture"("mediaKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProfilePicture_accountId_jid_key" ON "ProfilePicture"("accountId", "jid");

-- CreateIndex
CREATE INDEX "ProfilePicture_accountId_updatedAt_idx" ON "ProfilePicture"("accountId", "updatedAt");
