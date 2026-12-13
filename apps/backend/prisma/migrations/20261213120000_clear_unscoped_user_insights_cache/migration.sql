-- Discard summaries whose topic aggregates may have included other users' chats.
DELETE FROM "UserInsightsCache" WHERE "accountId" IS NULL;
