import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service';
import { QueueService } from '../queue/queue.service';
import { MessageService } from './message.service';

@Injectable()
export class MessageAnalysisSchedulerService {
  private readonly logger = new Logger(MessageAnalysisSchedulerService.name);
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
    private readonly messageService: MessageService,
  ) {}

  /**
   * Automatically re-queue unanalyzed messages that may have been lost from the SQLite queue.
   * Runs every 5 minutes as a safety net.
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async recoverUnanalyzedMessages() {
    if (this.isRunning) {
      this.logger.warn('Message recovery already in progress, skipping');
      return;
    }

    this.isRunning = true;

    try {
      // Hard timeout so a hung DB/queue operation cannot leave the guard flag
      // stuck forever. Set just under the 5-minute cron interval.
      const RECOVERY_TIMEOUT_MS = 4 * 60 * 1000;
      await Promise.race([
        this.runRecovery(),
        new Promise<void>((_, reject) =>
          setTimeout(
            () => reject(new Error(`Recovery did not complete within ${RECOVERY_TIMEOUT_MS}ms`)),
            RECOVERY_TIMEOUT_MS,
          ),
        ),
      ]);
    } catch (error: any) {
      this.logger.error(`[recoverUnanalyzedMessages] Recovery failed: ${error.message}`, error.stack);
    } finally {
      this.isRunning = false;
    }
  }

  private async runRecovery(): Promise<void> {
    this.logger.log('[recoverUnanalyzedMessages] Starting recovery scan');

    const staleThreshold = new Date(Date.now() - 5 * 60 * 1000);

    const messages = await this.prisma.message.findMany({
      where: {
        isAnalyzed: false,
        createdAt: { lt: staleThreshold },
        type: { in: ['TEXT', 'AUDIO', 'IMAGE', 'VIDEO', 'STICKER'] },
      },
      select: { id: true, type: true, chatId: true, accountId: true },
    });

    if (messages.length === 0) {
      this.logger.debug('[recoverUnanalyzedMessages] No stale unanalyzed messages found');
      return;
    }

    this.logger.log(`[recoverUnanalyzedMessages] Found ${messages.length} unanalyzed messages to re-queue`);

    let queued = 0;
    let failed = 0;

    for (const message of messages) {
      try {
        let success = false;
        switch (message.type) {
          case 'TEXT':
            // Recovery re-queue: skip the text-batching debounce window.
            success = await this.queueService.sendToTextQueue(message.id, {
              chatId: message.chatId,
              accountId: message.accountId,
              immediate: true,
            });
            break;
          case 'AUDIO':
            success = await this.queueService.sendToAudioQueue(message.id);
            break;
          case 'IMAGE':
          case 'STICKER':
            success = await this.queueService.sendToImageQueue(message.id);
            break;
          case 'VIDEO':
            success = await this.queueService.sendToVideoQueue(message.id);
            break;
        }

        if (success) {
          queued++;
        } else {
          failed++;
        }
      } catch (error: any) {
        this.logger.error(`[recoverUnanalyzedMessages] Failed to queue message ${message.id}: ${error.message}`);
        failed++;
      }
    }

    this.logger.log(`[recoverUnanalyzedMessages] Completed: ${queued} queued, ${failed} failed`);

    // Clean up expired jobs left behind by retries / recovery so the queue DB
    // does not grow unbounded.
    try {
      const cleared = this.queueService.clearExpiredJobs();
      this.logger.log(`[recoverUnanalyzedMessages] Cleared ${cleared} expired jobs`);
    } catch (error: any) {
      this.logger.error(`[recoverUnanalyzedMessages] Failed to clear expired jobs: ${error.message}`);
    }
  }
}
