-- Disconnect-notification state. SQLite requires one ADD COLUMN per statement.
ALTER TABLE "WhatsAppAccount" ADD COLUMN "lastConnectedAt" DATETIME;
ALTER TABLE "WhatsAppAccount" ADD COLUMN "disconnectedAt" DATETIME;
ALTER TABLE "WhatsAppAccount" ADD COLUMN "disconnectAlertSentAt" DATETIME;

CREATE INDEX "WhatsAppAccount_disconnectedAt_disconnectAlertSentAt_idx"
  ON "WhatsAppAccount" ("disconnectedAt", "disconnectAlertSentAt");
