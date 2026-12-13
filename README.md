# Magenli

Magenli is a self-hosted dashboard for monitoring linked WhatsApp accounts and flagging potentially harmful messages. A NestJS backend connects to WhatsApp through Baileys. A background worker analyzes messages and delivers alerts. The React dashboard shows messages, detections, and conversation insights.

Each installation keeps its application data, job queue, and downloaded media on local storage. Analysis calls OpenRouter for text and vision and Soniox for audio and video transcription. [Read how Magenli handles data](docs/privacy.md).

## Run locally with Docker

Install Docker with Compose v2 or later, Node.js 24, and pnpm 10. Run these commands from the repository root.

1. On a fresh checkout, copy the development environment template.

   ```bash
   cp .env.dev.example .env.dev
   ```

   In `.env.dev`, set `OPENROUTER_API_KEY` and `SONIOX_API_KEY` to keys from your own accounts. Generate a separate value for each of `JWT_SECRET`, `INTERNAL_API_KEY`, and `CONFIG_ENCRYPTION_KEY` by running `openssl rand -base64 32` three times. Keep the file private.

   The dashboard's OpenRouter budget warning uses status recorded in local SQLite. [Provider and budget behavior](docs/SYSTEM_ARCHITECTURE.md#ai-providers-and-notifications)

2. Install workspace dependencies and build the shared package. The Docker services mount its compiled output from the host.

   ```bash
   pnpm install --frozen-lockfile
   pnpm --filter @magenli/shared build
   ```

3. Start the stack and check the API after the services boot.

   ```bash
   bash scripts/docker-dev-up.sh
   curl --fail --silent --show-error http://localhost:8080/api/health
   ```

   A successful check returns JSON containing `"status":"ok"`. If the API is still starting, check the backend and worker logs before retrying. [Development commands and troubleshooting](scripts/README.md).

4. Open [http://localhost:8080](http://localhost:8080) and select **Sign up**. Follow the [WhatsApp onboarding guide](docs/USER_ONBOARDING_FLOW.md) to link an account and configure alerts.

Stop the development stack with `bash scripts/docker-dev-down.sh`. The database, media, and WhatsApp session files stay under `docker-data/`.

## Documentation

| Guide | What it covers |
| --- | --- |
| [Deploy and operate Magenli](docs/CICD-DEPLOYMENT-GUIDE.md) | Production Compose, CI image publishing, staging, and backups |
| [Connect WhatsApp and configure alerts](docs/USER_ONBOARDING_FLOW.md) | Signup, pairing, notifications, recovery, and deletion |
| [Development and maintenance scripts](scripts/README.md) | Logs, service restarts, shared package builds, and Prisma schema sync |
| [System architecture](docs/SYSTEM_ARCHITECTURE.md) | Services, storage, message processing, and providers |
| [Privacy](docs/privacy.md) | Stored data, external processing, and deletion controls |
| [Security](SECURITY.md) | How to report a vulnerability |

## License

Magenli is available under the [MIT License](LICENSE).
