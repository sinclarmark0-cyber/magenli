# Deploy and operate Magenli

The production Compose file runs Caddy, the API, and the worker in one container. Caddy serves the dashboard over HTTPS and proxies requests to the backend. The container keeps SQLite databases, media, and WhatsApp sessions in bind mounts. [System architecture](SYSTEM_ARCHITECTURE.md).

## Configure a production host

Use any Linux host with Docker Engine and the Compose plugin. Point your domain's DNS at the host. Allow inbound TCP ports 80 and 443 for Caddy and UDP port 443 if you use HTTP/3.

From a fresh checkout, copy `.env.docker.example` to `.env.docker`. Restrict access to the file. Set the following values before bringing up the container.

| Setting | Production value |
| --- | --- |
| `DOMAIN` | Your hostname without a scheme, such as `magenli.example.com` |
| `CORS_ALLOWED_ORIGINS` | Your full HTTPS origin, such as `https://magenli.example.com` |
| `DATABASE_URL` | `file:/data/app.db` |
| `QUEUE_DB_PATH` | `/data/queue.db` |
| `MEDIA_STORAGE_DIR` | `/app/media` |
| `BAILEYS_AUTH_DIR` | `/app/baileys-auth` |
| `BACKEND_URL`, `BACKEND_INTERNAL_URL` | `http://localhost:3000` |
| `WORKER_URL` | `http://localhost:3001` |
| `JWT_SECRET`, `INTERNAL_API_KEY`, `CONFIG_ENCRYPTION_KEY` | Separate values generated with `openssl rand -base64 32`. Keep the encryption key across upgrades to retain access to saved Gmail credentials. |
| `OPENROUTER_API_KEY`, `SONIOX_API_KEY` | Keys from your own analysis-provider accounts |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push keys and contact URI if you offer browser push notifications |

Create the runtime directories under the Compose project directory. Set their ownership for the container user, UID 1001.

```bash
sudo install -d -o 1001 -g 1001 data media baileys-auth temp logs/backend
```

## Deploy from source

Install Node.js 24 and pnpm 10 on the build machine. Compile the application before building the image. [Production Dockerfile](../Dockerfile.prod).

```bash
pnpm install --frozen-lockfile
pnpm prisma:generate
VITE_API_URL=/api pnpm build
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --build
```

## Publish and deploy a build from GitHub Actions

[Build & Push Docker Image](../.github/workflows/build-and-push.yml) runs on pushes to `main` that match its path filter. It compiles the workspace, runs the backend and worker tests, then publishes the image to GitHub Container Registry as `latest`, `v<version>`, and `sha-<short-commit>`. The publish job bumps the root package's patch version and pushes that change back to the branch.

To use a published image in production, create a separate `docker-compose.image.yml` alongside the production Compose file. Replace the sample repository and tag with the image you can pull from your registry.

```yaml
services:
  app:
    image: ghcr.io/example-owner/example-repo:v1.2.3
```

Use the same pair of Compose files on each update. Authenticate to the registry first if access is restricted.

```bash
docker compose -f docker-compose.prod.yml -f docker-compose.image.yml pull app
docker compose -f docker-compose.prod.yml -f docker-compose.image.yml up -d --no-build
```

For staging behind an existing HTTPS reverse proxy, use [the staging Compose file](../docker-compose.staging.yml) with the [staging Caddy configuration](../Caddyfile.staging). It serves HTTP on port 80 and uses production cookie settings, so use the proxy's HTTPS URL for browser sign-in.

## Verify the deployment

From the Compose project directory, check container status and recent logs. Then check the public API through Caddy using your configured hostname.

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail=100 app
curl --fail --silent --show-error https://magenli.example.com/api/health
```

The Docker health check covers Caddy. A successful API check returns JSON containing `"status":"ok"`. Look for Prisma migration errors and confirm that both the backend and the worker started.

If the API check fails, check DNS and the Caddy logs for certificate problems. Check the app logs for database path and permission errors, especially after restoring data. For analysis failures, check the worker's provider errors and the dashboard's OpenRouter budget warning.

## Back up and restore

Before an upgrade, record the running image tag or digest and back up the databases, media, WhatsApp session files, and `.env.docker`. Stop the app while copying the bind mounts `data/`, `media/`, and `baileys-auth/` together. Protect the backups as sensitive data. Preserve the Caddy volumes across deploys to reuse certificates.

If an upgrade fails, stop the app and determine whether migrations changed the database. For an incompatible schema change, restore the matching pre-upgrade database and runtime files before starting the previous image. Repeat the health checks after a restore.
