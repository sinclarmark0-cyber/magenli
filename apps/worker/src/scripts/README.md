# Worker integration scripts

Run these scripts against a disposable local development stack. They insert test records and send analysis requests using the running worker's provider configuration. Start the worker and apply database migrations first. Set `DATABASE_URL`, `QUEUE_DB_PATH`, and `MEDIA_STORAGE_DIR` in `apps/worker/.env` so the scripts and worker access the same test database, queue, and media files.

From `apps/worker`:

```bash
pnpm test:pipeline
pnpm test:video-analysis
```

The video test uses local `ffmpeg` with `libx264` to create a synthetic clip. It inserts a video message, enqueues analysis, and polls the database for up to three minutes. The test attempts to clean up its message and temporary clip. It may leave a test user and WhatsApp account in the development database.

If video analysis times out, check worker logs and confirm that the worker can read the test media file and is polling the same queue. A local script and a Docker worker need a shared mount and compatible media paths.

For prompt and model changes, use the [text harm evaluation harness](../../eval/README.md).
