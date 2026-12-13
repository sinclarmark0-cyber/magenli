import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { SqliteQueueService } from '../database/sqlite-queue.service';

type Schedule = 'hourly' | 'daily' | 'weekly';

const SCHEDULE_INTERVALS: Record<Schedule, number> = {
  hourly: 60 * 60 * 1000,        // 1 hour
  daily: 24 * 60 * 60 * 1000,    // 24 hours
  weekly: 7 * 24 * 60 * 60 * 1000, // 7 days
};

const CHAT_INSIGHTS_QUEUE = 'chat-insights';

@Injectable()
export class ChatInsightsSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatInsightsSchedulerService.name);
  private schedulerInterval: NodeJS.Timeout | null = null;
  private lastRunByAccount: Map<string, number> = new Map();

  constructor(
    private prisma: PrismaService,
    private sqliteQueue: SqliteQueueService,
  ) {}

  onModuleInit() {
    this.logger.log('Starting chat insights scheduler...');
    this.startScheduler();
  }

  onModuleDestroy() {
    this.stopScheduler();
  }

  /**
   * Start the scheduler that checks for accounts needing batch processing
   */
  private startScheduler(): void {
    // Check every 5 minutes for accounts that need processing
    const CHECK_INTERVAL = 5 * 60 * 1000;

    // Run immediately on startup
    this.runScheduledBatches();

    this.schedulerInterval = setInterval(() => {
      this.runScheduledBatches();
    }, CHECK_INTERVAL);

    this.logger.log(`Chat insights scheduler started (check interval: 5 minutes)`);
  }

  /**
   * Stop the scheduler
   */
  private stopScheduler(): void {
    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
      this.schedulerInterval = null;
      this.logger.log('Chat insights scheduler stopped');
    }
  }

  /**
   * Check all accounts and queue batch jobs for those that need processing
   */
  private async runScheduledBatches(): Promise<void> {
    try {
      // Get all accounts with their configs
      const accounts = await this.prisma.whatsAppAccount.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          AppConfig: {
            select: {
              enableChatInsights: true,
              chatInsightsSchedule: true,
            },
          },
        },
      });

      const now = Date.now();
      let queued = 0;

      for (const account of accounts) {
        const config = account.AppConfig;

        // Skip if chat insights not enabled
        if (!config?.enableChatInsights) {
          continue;
        }

        const schedule = (config.chatInsightsSchedule || 'daily') as Schedule;
        const intervalMs = SCHEDULE_INTERVALS[schedule] || SCHEDULE_INTERVALS.daily;

        // Check if enough time has passed since last run
        const lastRun = this.lastRunByAccount.get(account.id) || 0;
        const timeSinceLastRun = now - lastRun;

        if (timeSinceLastRun >= intervalMs) {
          // Queue a batch job for this account
          await this.queueBatchJob(account.id);
          this.lastRunByAccount.set(account.id, now);
          queued++;

          this.logger.log(
            `Queued batch job for account ${account.id} (${account.name}), schedule: ${schedule}`,
          );
        }
      }

      if (queued > 0) {
        this.logger.log(`Scheduled batch processing: queued ${queued} accounts`);
      }
    } catch (error: any) {
      this.logger.error(`Error in scheduled batch processing: ${error.message}`, error.stack);
    }
  }

  /**
   * Queue a batch job for an account (processes all chats)
   */
  async queueBatchJob(accountId: string): Promise<string> {
    // Queue without chatId = batch processing for all chats
    const jobId = await this.sqliteQueue.send(
      CHAT_INSIGHTS_QUEUE,
      { accountId },
      {
        retryLimit: 2,
        expireInSeconds: 60 * 60 * 24, // 24 hours to complete
      },
    );

    this.logger.debug(`Batch job ${jobId} queued for account ${accountId}`);
    return jobId;
  }

  /**
   * Queue a single chat job
   */
  async queueSingleChatJob(accountId: string, chatId: string): Promise<string> {
    const jobId = await this.sqliteQueue.send(
      CHAT_INSIGHTS_QUEUE,
      { accountId, chatId },
      {
        retryLimit: 3,
        expireInSeconds: 60 * 60, // 1 hour to complete
      },
    );

    this.logger.debug(`Single chat job ${jobId} queued for account ${accountId}, chat ${chatId}`);
    return jobId;
  }

  /**
   * Manually trigger batch processing for an account
   * (useful for testing or on-demand processing)
   */
  async triggerBatchForAccount(accountId: string): Promise<string> {
    this.logger.log(`Manual batch trigger for account ${accountId}`);
    const jobId = await this.queueBatchJob(accountId);
    this.lastRunByAccount.set(accountId, Date.now());
    return jobId;
  }

  /**
   * Get scheduler statistics
   */
  getStats(): {
    accountsTracked: number;
    queueStats: { total: number; ready: number; delayed: number };
  } {
    return {
      accountsTracked: this.lastRunByAccount.size,
      queueStats: this.sqliteQueue.getQueueStats(CHAT_INSIGHTS_QUEUE),
    };
  }
}
