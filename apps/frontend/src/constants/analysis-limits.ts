/**
 * Must stay in sync with `packages/shared/src/constants.ts` (MAX_HISTORY_MESSAGES_FOR_ANALYSIS).
 * The frontend does not import from @magenli/shared: its dist is CommonJS and
 * Vite fails named ESM imports from that bundle.
 */
export const MAX_HISTORY_MESSAGES_FOR_ANALYSIS = 500;
