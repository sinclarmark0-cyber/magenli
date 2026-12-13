import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { SqliteQueueService } from '../database/sqlite-queue.service';

const WEEKLY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export const BEHAVIORAL_ANALYSIS_QUEUE = 'behavioral-analysis';
const CHECK_INTERVAL = 10 * 60 * 1000; // 10 minutes

@Injectable()
export class BehavioralAlertSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BehavioralAlertSchedulerService.name);
  private schedulerInterval: NodeJS.Timeout | null = null;
  private lastRunByAccount: Map<string, number> = new Map();

  constructor(
    private prisma: PrismaService,
    private sqliteQueue: SqliteQueueService,
  ) {}

  onModuleInit() {
    this.logger.log('Starting behavioral alert scheduler...');
    this.startScheduler();
  }

  onModuleDestroy() {
    this.stopScheduler();
  }

  private startScheduler(): void {
    this.runScheduledBatches();

    this.schedulerInterval = setInterval(() => {
      this.runScheduledBatches();
    }, CHECK_INTERVAL);

    this.logger.log(`Behavioral alert scheduler started (check interval: 10 minutes)`);
  }

  private stopScheduler(): void {
    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
      this.schedulerInterval = null;
      this.logger.log('Behavioral alert scheduler stopped');
    }
  }

  private async runScheduledBatches(): Promise<void> {
    try {
      const accounts = await this.prisma.whatsAppAccount.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          AppConfig: {
            select: {
              enableBehavioralAlerts: true,
            },
          },
        },
      });

      const now = Date.now();
      let queued = 0;

      for (const account of accounts) {
        const config = account.AppConfig;

        if (!config?.enableBehavioralAlerts) {
          continue;
        }

        const lastRun = this.lastRunByAccount.get(account.id) || 0;
        const timeSinceLastRun = now - lastRun;

        if (timeSinceLastRun >= WEEKLY_INTERVAL_MS) {
          await this.queueBatchJob(account.id);
          this.lastRunByAccount.set(account.id, now);
          queued++;

          this.logger.log(
            `Queued behavioral analysis for account ${account.id} (${account.name}), schedule: weekly`,
          );
        }
      }

      if (queued > 0) {
        this.logger.log(`Scheduled behavioral analysis: queued ${queued} accounts`);
      }
    } catch (error: any) {
      this.logger.error(`Error in behavioral alert scheduler: ${error.message}`, error.stack);
    }
  }

  async queueBatchJob(accountId: string): Promise<string> {
    const jobId = await this.sqliteQueue.send(
      BEHAVIORAL_ANALYSIS_QUEUE,
      { accountId },
      {
        retryLimit: 2,
        expireInSeconds: 60 * 60 * 24,
      },
    );

    this.logger.debug(`Behavioral analysis batch job ${jobId} queued for account ${accountId}`);
    return jobId;
  }

  async triggerForAccount(accountId: string): Promise<string> {
    this.logger.log(`Manual behavioral analysis trigger for account ${accountId}`);
    const jobId = await this.queueBatchJob(accountId);
    this.lastRunByAccount.set(accountId, Date.now());
    return jobId;
  }

  getStats(): {
    accountsTracked: number;
    queueStats: { total: number; ready: number; delayed: number };
  } {
    return {
      accountsTracked: this.lastRunByAccount.size,
      queueStats: this.sqliteQueue.getQueueStats(BEHAVIORAL_ANALYSIS_QUEUE),
    };
  }
}
