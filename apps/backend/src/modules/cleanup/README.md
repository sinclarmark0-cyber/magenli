# Message cleanup

The backend runs message cleanup daily at 02:00 UTC. For each WhatsApp account, it uses the configured `retentionDays` and compares the cutoff with the message's database creation time. New accounts start with 15 days of retention. Cleanup attempts to remove the associated local media before deleting the message rows. Related detections are removed by the database cascade.

The authenticated endpoints apply to the signed-in user's WhatsApp accounts.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/cleanup/stats` | Reports the stored cutoff and eligible message and media counts for each account. |
| `POST /api/cleanup/manual` | Cleans up using each account's stored retention. |
| `POST /api/cleanup/manual?daysOld=15` | Applies a one-time retention override to the cleanup run. |

Use the stats endpoint before triggering manual cleanup with the stored settings. For account deletion, profile pictures, and backups, see [WhatsApp privacy and data handling](../../../../../docs/privacy.md).
