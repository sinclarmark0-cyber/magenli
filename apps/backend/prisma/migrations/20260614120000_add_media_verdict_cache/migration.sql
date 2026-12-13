-- Exact-bytes verdict cache for images/stickers (accuracy plan P2).
-- Re-forwarded memes/stickers are byte-identical, so a SHA-256 of the file
-- bytes lets us reuse the prior verdict instead of re-calling the vision
-- model. Per-account scope; promptVersion mismatch is treated as a miss.
CREATE TABLE "MediaVerdictCache" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "category" TEXT,
    "confidence" INTEGER NOT NULL,
    "reasoning" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "model" TEXT,
    "hitCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastHitAt" DATETIME,
    CONSTRAINT "MediaVerdictCache_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "WhatsAppAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MediaVerdictCache_accountId_contentHash_key" ON "MediaVerdictCache"("accountId", "contentHash");
CREATE INDEX "MediaVerdictCache_accountId_contentHash_idx" ON "MediaVerdictCache"("accountId", "contentHash");
