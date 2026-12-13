import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service';
import { TimelineService } from './timeline.service';

@Injectable()
export class TimelineSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(TimelineSchedulerService.name);
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly timelineService: TimelineService,
  ) {}

  onModuleInit() {
    this.logger.log('Timeline scheduler initialized');
  }

  /**
   * Generate daily snapshots for all active accounts
   * Runs at 2:00 AM every day
   */
  @Cron('0 2 * * *')
  async handleDailySnapshotGeneration() {
    if (this.isRunning) {
      this.logger.warn('Snapshot generation already in progress, skipping');
      return;
    }

    this.isRunning = true;
    this.logger.log('Starting daily snapshot generation...');

    try {
      // Get all active accounts
      const accounts = await this.prisma.whatsAppAccount.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
      });

      let totalGenerated = 0;
      let totalUpdated = 0;
      let accountsProcessed = 0;

      for (const account of accounts) {
        try {
          const result = await this.timelineService.generateSnapshots(account.id);
          totalGenerated += result.generated;
          totalUpdated += result.updated;
          accountsProcessed++;

          this.logger.debug(
            `Account ${account.name}: ${result.generated} created, ${result.updated} updated`,
          );
        } catch (error: any) {
          this.logger.error(
            `Failed to generate snapshots for account ${account.name}: ${error.message}`,
          );
        }
      }

      this.logger.log(
        `Daily snapshot generation completed: ${accountsProcessed} accounts, ${totalGenerated} created, ${totalUpdated} updated`,
      );
    } catch (error: any) {
      this.logger.error(`Daily snapshot generation failed: ${error.message}`, error.stack);
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Backfill historical snapshots for accounts that don't have them yet
   * This generates snapshots for the past 30 days
   * Runs once per day at 3:00 AM (after the daily snapshot generation)
   */
  @Cron('0 3 * * *')
  async handleHistoricalBackfill() {
    if (this.isRunning) {
      this.logger.warn('Backfill already in progress, skipping');
      return;
    }

    this.isRunning = true;
    this.logger.log('Starting historical snapshot backfill...');

    try {
      // Get accounts that have messages but few or no snapshots
      const accounts = await this.prisma.whatsAppAccount.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          _count: {
            select: { Message: true, TimelineSnapshot: true },
          },
        },
      });

      for (const account of accounts) {
        // Only backfill if there are messages but very few snapshots
        if (account._count.Message > 0 && account._count.TimelineSnapshot < 10) {
          try {
            await this.backfillAccountSnapshots(account.id, 30);
            this.logger.log(`Backfilled snapshots for account ${account.name}`);
          } catch (error: any) {
            this.logger.error(
              `Failed to backfill account ${account.name}: ${error.message}`,
            );
          }
        }
      }

      this.logger.log('Historical snapshot backfill completed');
    } catch (error: any) {
      this.logger.error(`Historical backfill failed: ${error.message}`, error.stack);
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Backfill snapshots for a specific account for the past N days
   */
  private async backfillAccountSnapshots(
    accountId: string,
    days: number,
  ): Promise<void> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Get unique chats for this account
    const chats = await this.prisma.message.groupBy({
      by: ['chatId', 'senderId', 'senderName'],
      where: { accountId },
    });

    const uniqueChats = new Map<string, { senderId: string; senderName: string }>();
    for (const chat of chats) {
      if (!uniqueChats.has(chat.chatId)) {
        uniqueChats.set(chat.chatId, {
          senderId: chat.senderId,
          senderName: chat.senderName,
        });
      }
    }

    // Generate snapshots for each day in the past
    for (let i = days; i >= 0; i--) {
      const date = new Date(today);
      date.setDate(date.getDate() - i);

      for (const [chatId, chatInfo] of uniqueChats) {
        await this.generateSnapshotForDate(
          accountId,
          chatId,
          chatInfo.senderId,
          chatInfo.senderName,
          date,
        );
      }
    }
  }

  /**
   * Generate a snapshot for a specific chat on a specific date
   */
  private async generateSnapshotForDate(
    accountId: string,
    chatId: string,
    contactJid: string,
    contactName: string,
    date: Date,
  ): Promise<void> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    // Check if snapshot already exists
    const existing = await this.prisma.timelineSnapshot.findUnique({
      where: { accountId_chatId_date: { accountId, chatId, date: startOfDay } },
    });

    if (existing) return; // Skip if already exists

    // Get message count for the day
    const messageCount = await this.prisma.message.count({
      where: {
        accountId,
        chatId,
        timestamp: { gte: startOfDay, lte: endOfDay },
      },
    });

    // Skip days with no messages
    if (messageCount === 0) return;

    // Get detections for the day
    const detections = await this.prisma.detection.findMany({
      where: {
        accountId,
        Message: {
          chatId,
          timestamp: { gte: startOfDay, lte: endOfDay },
        },
      },
      select: { confidence: true },
    });

    const detectionCount = detections.length;
    const avgConfidence =
      detectionCount > 0
        ? detections.reduce((sum, d) => sum + d.confidence, 0) / detectionCount
        : null;

    // For historical data, we don't have ChatInsights history, so use null
    // Risk score will be calculated without sentiment
    const riskScore = this.calculateHistoricalRiskScore(
      messageCount,
      detectionCount,
      avgConfidence,
    );

    await this.prisma.timelineSnapshot.create({
      data: {
        accountId,
        chatId,
        contactJid,
        contactName,
        date: startOfDay,
        messageCount,
        detectionCount,
        avgConfidence,
        riskScore,
        sentiment: null,
        topics: '[]',
        patterns: '[]',
      },
    });
  }

  /**
   * Calculate risk score for historical data (without sentiment/behavioral data)
   */
  private calculateHistoricalRiskScore(
    messageCount: number,
    detectionCount: number,
    avgConfidence: number | null,
  ): number {
    const detectionFrequency =
      messageCount > 0 ? Math.min(detectionCount / messageCount, 1) : 0;
    const confidenceScore = avgConfidence ? avgConfidence / 100 : 0;

    // Simplified formula without sentiment/behavioral data
    const riskScore = (detectionFrequency * 0.6 + confidenceScore * 0.4) * 100;
    return Math.round(riskScore * 10) / 10;
  }
}
