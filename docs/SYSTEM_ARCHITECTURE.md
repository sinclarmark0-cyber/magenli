# Magenli system architecture

Magenli is a self-contained WhatsApp monitoring app. A deployment has one application database and can serve multiple signed-in users. Each user can link up to three WhatsApp accounts, with independent connections, settings, and analysis data. An operator can deploy one instance per family or organization, with its own database, credentials, and media. Hosted signup, billing, and tenant provisioning belong to infrastructure outside this repository.

## Components

| Component | Responsibilities | Source |
| --- | --- | --- |
| Dashboard | React PWA for pairing accounts, browsing messages and detections, viewing insights, and changing settings | [Frontend](../apps/frontend/src) |
| Backend API | NestJS HTTP API, Baileys connections, message ingestion, dashboard queries, and notification delivery | [Backend](../apps/backend/src) |
| Worker | NestJS process that polls the queue, analyzes messages, generates insights, and processes alerts | [Worker](../apps/worker/src) |
| Shared package | Common TypeScript types and utilities | [Shared](../packages/shared) |

## Authentication and storage

Email and password signup and login happen on the app instance. The backend signs a JWT and returns it in an HTTP-only, SameSite Strict `token` cookie. Production cookies require HTTPS. Account-scoped endpoints verify the signed-in user's ownership of the requested account. Worker-to-backend calls use `X-Internal-API-Key`. [Authentication](../apps/backend/src/auth) · [Account service](../apps/backend/src/modules/accounts/account.service.ts)

| Store | Contents |
| --- | --- |
| Application SQLite database | Users, WhatsApp accounts, session metadata, settings, messages, detections, and insights |
| Queue SQLite database | Jobs shared by the backend and worker through `better-sqlite3` using write-ahead logging |
| Local media directory | Downloaded WhatsApp attachments that the worker can read |
| Baileys authentication directory | WhatsApp credentials under `BAILEYS_AUTH_DIR/<accountId>/` |

Backend and worker share the application database. Each generates its own Prisma client from a mirrored schema. The backend migration history is applied at container startup. The Prisma relationships scope messages, detections, settings, and most related records to the WhatsApp account. User preferences and push subscriptions belong to the user. [Backend schema](../apps/backend/prisma/schema.prisma) · [Worker schema](../apps/worker/prisma/schema.prisma) · [Backend queue](../apps/backend/src/modules/queue/sqlite-queue.service.ts) · [Worker queue](../apps/worker/src/database/sqlite-queue.service.ts)

## Pairing and message processing

1. The user adds an account and opens the pairing screen. The backend starts a Baileys client for that account and serves the QR code through `GET /api/whatsapp/accounts/:accountId/qr`.
2. Baileys saves credentials when they change. The connection manager restores persisted sessions and handles reconnects. Initial history import is controlled by `WHATSAPP_HISTORY_MESSAGES_PER_CHAT`.
3. Ingestion receives Baileys message events, applies account and rate-limit rules, persists messages and attachments, and enqueues analysis based on message type.
4. Worker processors read the account settings and analyze the job. Live text can be screened in batches by account and chat after the enqueue delay. History imports and recovery requeues bypass the text delay. `TEXT_BATCH_ENABLED` controls batching in both processes.
5. The worker records analysis outcomes and detections. Account settings control thresholds, enabled categories, and alert channels. Separate scheduled work produces behavioral alerts and chat insights. The backend maintains daily risk snapshots and recovers stale unanalyzed messages.

[WhatsApp integration](../apps/backend/src/modules/whatsapp) · [Message recovery](../apps/backend/src/modules/message/message-analysis-scheduler.service.ts) · [Worker processors](../apps/worker/src/processors)

## AI providers and notifications

The worker calls OpenRouter directly for text, vision, behavioral analysis, and chat insights. The backend also calls OpenRouter for conversation summaries. The worker sends audio to Soniox's async speech-to-text API and uses ffmpeg to extract audio and frames for video analysis. Provider credentials are configured on the instance. Model selection comes from the worker's `OPENROUTER_*_MODEL` variables. [OpenRouter client](../apps/worker/src/services/openrouter-client.service.ts) · [Soniox client](../apps/worker/src/services/soniox-stt.service.ts) · [Conversation summaries](../apps/backend/src/modules/message/conversation-summary.service.ts)

When the worker detects an OpenRouter budget error, it records the instance status in `BudgetState`. The dashboard reads `GET /api/budget/status`. After a successful OpenRouter call clears the status, messages marked with `budget_exceeded` return to the unanalyzed state for the backend recovery job. [Budget guard](../apps/worker/src/services/budget-guard.service.ts) · [Budget endpoint](../apps/backend/src/modules/budget/budget.controller.ts)

Live dashboard notifications use an authenticated Socket.IO connection. Web Push uses VAPID credentials. Email alerts use each WhatsApp account's Gmail sender and app password configured under **Settings → Notifications**. The backend encrypts the app password with `CONFIG_ENCRYPTION_KEY` and sends through Gmail SMTP. [Notifications](../apps/backend/src/modules/notifications) · [Email](../apps/backend/src/modules/email) · [Data handling and retention](privacy.md)

## Deployment

The production image runs Caddy, the backend, and the worker in one container. Caddy serves the compiled dashboard from `/srv/frontend` and proxies `/api/*` to the backend on port 3000. Only Caddy's ports 80 and 443 are published by the production Compose file. The startup script applies Prisma migrations and watches all three processes. Mount and retain the data, media, Baileys authentication, and Caddy storage across container replacements. [Production image](../Dockerfile.prod) · [Production Compose](../docker-compose.prod.yml) · [Caddy configuration](../Caddyfile.prod) · [Startup script](../scripts/start-prod.sh)

Socket.IO uses `/notifications` as its namespace and `/socket.io/` as its default HTTP transport path. The production and staging Caddy files declare `/notifications*` handlers. Deployments using live dashboard notifications need to route `/socket.io/*` to the backend for WebSocket upgrades and polling. [Socket.IO client](../apps/frontend/src/services/socket.ts) · [Notification gateway](../apps/backend/src/modules/notifications/notifications.gateway.ts)

Docker development runs separate Caddy, frontend, backend, and worker containers. Caddy listens on localhost port 8080, Vite on port 5173, and the backend API is exposed directly on port 3001. The development stack persists files under `docker-data/`. [Development Compose](../docker-compose.dev.yml) · [Setup instructions](../README.md)
