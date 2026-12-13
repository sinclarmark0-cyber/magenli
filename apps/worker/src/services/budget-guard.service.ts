import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

// Thrown when an OpenRouter call returns a budget/credit exhaustion error
// (429 with a budget message, or 402 insufficient credits). Distinct from
// generic 429s (upstream model RPM caps) so callers can mark the in-flight
// message failed and drive the local BudgetState row that the PWA uses for
// the "limit hit" banner.
export class BudgetExceededError extends Error {
  constructor(message = 'OpenRouter budget exceeded') {
    super(message);
    this.name = 'BudgetExceededError';
  }
}

// Budget-overrun bodies say "ExceededBudget: ... max_budget" or "insufficient
// credits". We match the budget keyword to avoid pausing on upstream model
// RPM 429s.
function looksLikeBudgetError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; message?: string; error?: { message?: string } };
  if (e.status !== 429 && e.status !== 402) return false;
  const haystack = `${e.message ?? ''} ${e.error?.message ?? ''}`.toLowerCase();
  return /budget|maxbudget|exceeded.*budget|exceededbudget|insufficient.*credit/.test(haystack);
}

// instanceof only. These errors are produced by withBudgetGuard inside the
// same process and never cross a serialization boundary, so duck-typing on a
// generically-named property would only add collision risk with third-party
// SDKs or future framework interceptors.
export function isBudgetExceededError(err: unknown): err is BudgetExceededError {
  return err instanceof BudgetExceededError;
}

// Wrap an async OpenRouter call so any budget exhaustion surfaces as a typed
// `BudgetExceededError`. Use only on the AI-call boundary, not whole processors.
export async function withBudgetGuard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (looksLikeBudgetError(err)) {
      throw new BudgetExceededError();
    }
    throw err;
  }
}

// Reflects what the worker most recently observed from OpenRouter. Persisted in
// the BudgetState singleton row so the backend can serve it through
// GET /api/budget/status. Writes are best-effort — a DB hiccup never blocks
// message processing.
@Injectable()
export class BudgetGuardService {
  private readonly logger = new Logger(BudgetGuardService.name);

  constructor(private readonly prisma: PrismaService) {}

  async recordOverBudget(): Promise<void> {
    try {
      await this.prisma.budgetState.upsert({
        where: { id: 1 },
        create: { id: 1, overBudget: true, lastReason: 'budget_exceeded' },
        update: { overBudget: true, lastReason: 'budget_exceeded' },
      });
    } catch (err) {
      this.logger.warn(`recordOverBudget failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  async recordSuccess(): Promise<void> {
    try {
      // Conditional update: only flip when currently true, to avoid writing
      // every successful call.
      const result = await this.prisma.budgetState.updateMany({
        where: { id: 1, overBudget: true },
        data: { overBudget: false, lastReason: null },
      });
      if (result.count > 0) {
        this.logger.log('BudgetState cleared: OpenRouter call succeeded after over-budget');
        await this.requeueBudgetFailedMessages();
      }
    } catch (err) {
      this.logger.warn(`recordSuccess failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  // Backfill after a budget reset: messages that arrived while over budget
  // were marked failed (`failureReason: 'budget_exceeded'`) so processors
  // wouldn't churn on them. Once the budget refills, flip exactly those back
  // to unanalyzed — the backend's 5-minute recovery cron
  // (recoverUnanalyzedMessages) re-queues anything with isAnalyzed=false, so
  // the over-budget window leaves no permanent scanning gap. Runs only on the
  // over-budget → ok transition, so it's a one-shot per episode.
  private async requeueBudgetFailedMessages(): Promise<void> {
    try {
      const flipped = await this.prisma.message.updateMany({
        where: { isAnalyzed: true, failureReason: 'budget_exceeded' },
        data: { isAnalyzed: false, failureReason: null },
      });
      if (flipped.count > 0) {
        this.logger.log(
          `Budget refilled: re-queued ${flipped.count} message(s) skipped while over budget`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `requeueBudgetFailedMessages failed: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
}
