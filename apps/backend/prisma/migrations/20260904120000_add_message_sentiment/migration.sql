-- AlterTable
ALTER TABLE "Message" ADD COLUMN "sentiment" TEXT;

-- CreateIndex
CREATE INDEX "Message_accountId_sentiment_idx" ON "Message"("accountId", "sentiment");
