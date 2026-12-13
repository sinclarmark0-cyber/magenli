# AGENTS.md for the backend

The NestJS backend handles authentication, WhatsApp connections, message ingestion, and dashboard API requests. Read the [system architecture](../../docs/SYSTEM_ARCHITECTURE.md) for flows that cross the backend, worker, and database.

## Authorization and data isolation

- Use `JwtAuthGuard` and `@CurrentUser()` for signed-in HTTP endpoints. The dashboard authenticates with the HTTP-only `token` cookie.
- For a user-supplied account ID, call `WhatsAppAccountService.validateOwnership(user.userId, accountId)` before operating on that account. Scope account-specific queries by `accountId` and use `userId` for queries across the user's accounts. The account ID can come from a path parameter, a query parameter, or the `X-WhatsApp-Account-ID` header depending on the endpoint.
- Keep worker-only operations behind the existing internal API guard and `X-Internal-API-Key` header. Validate the account or resource scope required by the operation.
- Review `src/main.ts` and `src/common/utils/` when changing request validation, CORS, security headers, or rate limits. REST controllers use the `/api` global prefix.

## WhatsApp and persistence

- Begin connection changes in `src/modules/whatsapp/`. `WhatsAppManagerService` coordinates client lifecycle, connection retries, history sync, and message operations. Follow the account ID through pairing, ingestion, and cleanup.
- Pairing uses the account-scoped endpoints in `whatsapp.controller.ts`. Auth state is stored under `BAILEYS_AUTH_DIR` in a directory per account. Keep that state persistent to restore connections without a new QR scan.
- Change the application schema in `prisma/schema.prisma` and follow the [repository schema workflow](../../AGENTS.md#cross-app-changes). The backend holds the migration history applied by development and production containers. Preserve account scoping, indexes used by message queries, and existing cascade behavior.
- Start message analysis changes in `src/modules/message/` and `src/modules/queue/`. Match worker queue names and payloads, including any account and chat identifiers used by text batching or recovery.

## Local verification

Run `pnpm dev:backend`, `pnpm build:backend`, or `pnpm --filter @magenli/backend test` from the repository root. Use the [backend environment example](.env.example) for native development. The `test:multi-user` script expects a development database with multiple users.
