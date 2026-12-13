# AGENTS.md

Magenli monitors linked WhatsApp accounts and analyzes messages for harmful content. The pnpm and Nx workspace contains the NestJS backend and worker, the React dashboard, and `packages/shared`.

## Read when working on

- Backend endpoints, WhatsApp sessions, or account authorization. [Backend guidance](apps/backend/AGENTS.md)
- Routes, settings, UI, localization, or PWA behavior. [Frontend guidance](apps/frontend/AGENTS.md)
- Ingestion, queues, AI providers, storage, or deployment topology. [System architecture](docs/SYSTEM_ARCHITECTURE.md)
- Local development, environment files, or self-hosted installation. [README](README.md)

## Cross-app changes

- Treat the signed-in user and the selected WhatsApp account as separate scopes. Check account ownership before accessing account data and constrain the query to that scope.
- Update the backend and worker Prisma schemas together. Edit the backend schema, run `pnpm prisma:sync`, and validate with `pnpm prisma:validate-sync`. Keep migrations consistent with the new schema and regenerate both Prisma clients with `pnpm prisma:generate`.
- Keep the backend and worker queue contracts compatible. Both processes use the same application database, queue database, and media storage.
- Preserve the persisted database, media, and Baileys credentials when rebuilding or restarting containers. Use example environment files for documentation and keep real credentials and message data in local or deployment storage.
- Add dashboard strings in English, Hebrew, and Russian. Check right-to-left layout when changing shared UI.

## Development workflow

Use Node.js 24 and the pnpm version pinned in [package.json](package.json). Build `@magenli/shared` before running an application in a fresh checkout. The root and component package manifests define the supported scripts.

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

## Nx

- Discover projects and targets with `pnpm nx show projects` and `pnpm nx show project <project>`.
- Prefer `pnpm nx run <project>:<target>` for registered tasks. Check `--help` for unfamiliar options.
- Use the `nx-workspace` skill for workspace discovery and `nx-generate` first for scaffolding when those skills are available.

<!-- nx configuration end-->

## Agent workflows

- Local issues and specs. [Issue tracker](docs/agents/issue-tracker.md)
- Triage states. [Triage labels](docs/agents/triage-labels.md)
- Glossary and architecture decision records. [Domain documentation](docs/agents/domain.md)
