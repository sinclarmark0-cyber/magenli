# Development and maintenance scripts

Run commands from the repository root. Use the [Docker quick start](../README.md#run-locally-with-docker) for first-time setup.

## Development

| Task | Command |
| --- | --- |
| Start the stack | `bash scripts/docker-dev-up.sh` |
| Follow backend and worker logs | `docker compose -f docker-compose.dev.yml logs -f backend-dev worker-dev` |
| Restart after backend or worker source changes | `docker compose -f docker-compose.dev.yml restart backend-dev worker-dev` |
| Rebuild images after dependency changes | `docker compose -f docker-compose.dev.yml up -d --build` |
| Recreate containers after changing `.env.dev` | `docker compose -f docker-compose.dev.yml up -d --force-recreate` |
| Stop the stack | `bash scripts/docker-dev-down.sh` |

Vite reloads frontend changes. After editing the shared package, run `pnpm --filter @magenli/shared build` again and restart the services that use the changed output.

The backend applies Prisma migrations at startup. For changes to the Prisma schema, update and verify both copies before rebuilding the images and regenerating their clients.

```bash
bash scripts/sync-prisma-schemas.sh
bash scripts/validate-schema-sync.sh
```

The sync script copies the backend schema to the worker. Commit any migration files from the backend along with both schema files.

## Development troubleshooting

- The dashboard runs at `http://localhost:8080` through Caddy. Direct Vite access is available at `http://localhost:5173`. The direct API is at `http://localhost:3001/api`.
- For an API startup failure, check `backend-dev` logs for migration, environment, or file-permission errors. Make sure the backend and worker can write their mounted paths under `docker-data/`. The images run as UID 1001.
- For missing analysis, check `worker-dev` logs for job processing and provider errors. The backend and worker share the SQLite files in `docker-data/db/`.
- `docker-dev-down.sh --volumes` removes Compose-managed volumes after confirmation. Bind-mounted files under `docker-data/` persist.

## Production and staging

Use the [deployment guide](../docs/CICD-DEPLOYMENT-GUIDE.md) to prepare environment values, deploy with Compose, and verify the result. The production image runs [the container entrypoint](start-prod.sh) to apply migrations and start Caddy, the API, and the worker.
