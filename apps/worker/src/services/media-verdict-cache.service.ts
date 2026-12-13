import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { PrismaService } from '../database/prisma.service';
import { HarmCategory } from '../shared/prisma-types';

export interface CachedVerdict {
  category: HarmCategory | null;
  confidence: number;
  reasoning: string;
}

/**
 * Exact-bytes verdict cache for images/stickers (accuracy plan P2).
 *
 * Re-forwarded memes/stickers arrive byte-for-byte identical on WhatsApp, so a
 * SHA-256 of the downloaded file is a stable key. The first analysis pays the
 * vision model; every later sighting of the same bytes reuses the verdict —
 * consistent results and a large cut in vision spend (stickers especially
 * repeat heavily). Computing the hash streams the file, so it adds negligible
 * CPU/RAM on the family VM and never decodes the image.
 *
 * Cache entries are scoped per account (no cross-family sharing) and are
 * invalidated whenever the vision prompt version changes, so a prompt upgrade
 * never serves stale verdicts.
 */
@Injectable()
export class MediaVerdictCacheService {
  private readonly logger = new Logger(MediaVerdictCacheService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Stream a SHA-256 hex digest of the file bytes (no full-file buffering). */
  async hashFile(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = createHash('sha256');
      const stream = createReadStream(filePath);
      stream.on('error', reject);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
    });
  }

  /**
   * Look up a cached verdict for these exact bytes. Returns null on a miss or
   * when the stored verdict predates the current vision prompt version (treated
   * as a miss so the caller re-analyzes). Bumps hit bookkeeping on a hit.
   */
  async lookup(
    accountId: string,
    contentHash: string,
    currentPromptVersion: string,
  ): Promise<CachedVerdict | null> {
    let row: {
      category: string | null;
      confidence: number;
      reasoning: string;
      promptVersion: string;
    } | null = null;
    try {
      row = await this.prisma.mediaVerdictCache.findUnique({
        where: { accountId_contentHash: { accountId, contentHash } },
        select: {
          category: true,
          confidence: true,
          reasoning: true,
          promptVersion: true,
        },
      });
    } catch (err: any) {
      // A cache failure must never block analysis — fall through to a miss.
      this.logger.warn(`Verdict cache lookup failed: ${err.message}`);
      return null;
    }

    if (!row || row.promptVersion !== currentPromptVersion) {
      return null;
    }

    // Best-effort hit bookkeeping; never block on it.
    this.prisma.mediaVerdictCache
      .update({
        where: { accountId_contentHash: { accountId, contentHash } },
        data: { hitCount: { increment: 1 }, lastHitAt: new Date() },
      })
      .catch(() => undefined);

    return {
      category: this.toHarmCategory(row.category),
      confidence: row.confidence,
      reasoning: row.reasoning,
    };
  }

  /** Upsert the verdict for these bytes. Best-effort — caching never throws. */
  async store(
    accountId: string,
    contentHash: string,
    verdict: CachedVerdict,
    promptVersion: string,
    model: string | null,
  ): Promise<void> {
    try {
      await this.prisma.mediaVerdictCache.upsert({
        where: { accountId_contentHash: { accountId, contentHash } },
        create: {
          accountId,
          contentHash,
          category: verdict.category,
          confidence: verdict.confidence,
          reasoning: verdict.reasoning,
          promptVersion,
          model,
        },
        update: {
          category: verdict.category,
          confidence: verdict.confidence,
          reasoning: verdict.reasoning,
          promptVersion,
          model,
        },
      });
    } catch (err: any) {
      this.logger.warn(`Verdict cache store failed: ${err.message}`);
    }
  }

  private toHarmCategory(value: string | null): HarmCategory | null {
    if (!value) return null;
    const valid = Object.values(HarmCategory);
    return valid.includes(value as HarmCategory) ? (value as HarmCategory) : null;
  }
}
