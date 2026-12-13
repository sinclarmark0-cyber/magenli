# AGENTS.md for the frontend

The React dashboard uses Vite, TanStack Router and Query, MUI, Emotion, and i18next. Read the [product principles](../../PRODUCT.md) for UX decisions and the [design system](../../DESIGN.md) for styling. Use the active theme in `src/theme.ts` when choosing component styles and tokens.

## Routes and data

- Register routes in `src/router.tsx` and implement each route in `src/routes/`. The detections screen is served at `/detections`, with its component stored under `src/routes/messages/`.
- Use `src/services/api.ts` for REST calls. It sends credentials with requests and adds the selected account and language headers. Read user, account, language, and notification state from `src/store/`. Include the account in query keys for account-scoped data.
- Use `src/services/socket.ts` for live notifications and `src/services/pushSubscription.ts` for Web Push.
- `VITE_API_URL` configures the REST base URL, including `/api`. The REST client defaults to `http://localhost:3000/api` when the variable is unset. Use `VITE_API_URL=/api` to route REST requests through the frontend origin. See the [deployment architecture](../../docs/SYSTEM_ARCHITECTURE.md#deployment) for the Socket.IO transport.

## Localization and PWA

- Update all three locale files under `src/locales/{en,he,ru}/` when changing copy. Register new namespaces in `src/i18n/config.ts`. Verify Hebrew layout with the right-to-left theme and Emotion cache.
- The manifest lives at `public/manifest.json`. Vite builds the custom service worker from `src/sw.ts`. Registration and update checks run in `src/App.tsx`.
- The app displays the root package version via `__APP_VERSION__`. Set `VITE_APP_COMMIT` in the build environment to override it.

## Local verification

Run `pnpm dev:frontend` for Vite on port 5173, `pnpm build:frontend` for type checking and a production build, or `pnpm start:frontend` to preview that build. Run the backend or Docker development stack when verifying authenticated screens. [Development setup](../../README.md)
