-- Preserve message content on terminal analysis failure: move the failure
-- indicator out of Message.content into a dedicated nullable column.
-- Existing rows that already had content overwritten with '[FAILED] ...'
-- are left alone (original text was destroyed and cannot be recovered).
ALTER TABLE "Message" ADD COLUMN "failureReason" TEXT;
