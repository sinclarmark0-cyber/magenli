import { Injectable, Logger } from '@nestjs/common';
import { SqliteQueueService } from '../database/sqlite-queue.service';
import { BEHAVIORAL_ANALYSIS_QUEUE } from './behavioral-alert-scheduler.service';
import type { AnalysisResult } from './llm.service';

/**
 * Tier-1 categories that, when detected on a single message with high
 * confidence, fire an immediate behavioral-analysis re-run for that chat.
 *
 * These are the categories where waiting up to a week for the scheduled
 * behavioral pass is genuinely unsafe — grooming or violence indicators
 * deserve same-day deep analysis, not the weekly digest.
 */
const TIER1_CATEGORIES: ReadonlySet<string> = new Set([
  'SEXUAL_CONTENT',
  'THREATS_VIOLENCE',
  'SELF_HARM',
  'HATE_SPEECH',
]);

// AnalysisResult.confidence is on a 0-100 scale (see llm.service.ts).
const DEFAULT_CONF_THRESHOLD = 70;
const HARASSMENT_HIGH_CONF_THRESHOLD = 80;
const DEDUP_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

interface TriggerPayload {
  accountId: string;
  chatId: string;
  triggeredBy: string; // e.g. "category:SEXUAL_CONTENT"
  triggeringMessageId?: string;
  triggeringConfidence?: number;
}

/**
 * Decides whether a per-message classification result warrants an immediate
 * behavioral analysis, and enqueues it (deduplicated per chat).
 *
 * Single-tenant assumption: one worker process per family server, so a
 * process-local Map is sufficient for dedup. If we ever consolidate to
 * multi-tenant workers this needs to move to Redis or the SQLite queue.
 */
@Injectable()
export class BehavioralTriggerService {
  private readonly logger = new Logger(BehavioralTriggerService.name);

  /** Map<dedupKey, expiresAtMs>. Pruned lazily on access. */
  private readonly recentTriggers = new Map<string, number>();

  constructor(private readonly sqliteQueue: SqliteQueueService) {}

  /** Returns the trigger reason string when this analysis should fire one, else null. */
  shouldTrigger(analysis: AnalysisResult | null | undefined): string | null {
    if (!analysis?.category) return null;
    const confidence = (analysis as any).confidence ?? 0;

    if (analysis.category === 'HARASSMENT') {
      return confidence >= HARASSMENT_HIGH_CONF_THRESHOLD
        ? `category:HARASSMENT`
        : null;
    }
    return TIER1_CATEGORIES.has(analysis.category) && confidence >= DEFAULT_CONF_THRESHOLD
      ? `category:${analysis.category}`
      : null;
  }

  /**
   * Enqueue a behavioral-analysis job for this chat unless one was triggered
   * for the same chat within the dedup window. Returns true if enqueued.
   */
  async enqueueIfNew(payload: TriggerPayload): Promise<boolean> {
    const dedupKey = `${payload.accountId}:${payload.chatId}`;
    const now = Date.now();
    this.pruneExpired(now);

    const expiresAt = this.recentTriggers.get(dedupKey);
    if (expiresAt && expiresAt > now) {
      this.logger.debug(
        `Behavioral trigger deduped for chat ${payload.chatId} (cooling down for ${Math.round((expiresAt - now) / 60000)}m)`,
      );
      return false;
    }

    this.recentTriggers.set(dedupKey, now + DEDUP_TTL_MS);

    try {
      await this.sqliteQueue.send(BEHAVIORAL_ANALYSIS_QUEUE, payload);
      this.logger.warn(
        `🚨 Tier-1 behavioral trigger for chat ${payload.chatId}: ${payload.triggeredBy} (conf=${payload.triggeringConfidence ?? 'n/a'})`,
      );
      return true;
    } catch (err) {
      // Roll back the dedup entry so the next message has another shot.
      this.recentTriggers.delete(dedupKey);
      throw err;
    }
  }

  private pruneExpired(now: number): void {
    if (this.recentTriggers.size < 256) return; // amortize
    for (const [key, expiresAt] of this.recentTriggers) {
      if (expiresAt <= now) this.recentTriggers.delete(key);
    }
  }
}
