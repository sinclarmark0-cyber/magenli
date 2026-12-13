import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ConfigService as AppConfigService } from './config.service';

@Injectable()
export class CleanupService implements OnModuleInit {
  private readonly logger = new Logger(CleanupService.name);
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor(
    private prisma: PrismaService,
    private appConfigService: AppConfigService,
  ) {}

  onModuleInit() {
    // Start cleanup task - runs every 6 hours
    this.startCleanupTask();
  }

  /**
   * Start the periodic cleanup task
   */
  startCleanupTask() {
    this.logger.log('Starting data retention cleanup task...');

    // Run immediately on start
    this.runCleanup();

    // Then run every 6 hours
    this.cleanupInterval = setInterval(() => {
      this.runCleanup();
    }, 6 * 60 * 60 * 1000); // 6 hours in milliseconds
  }

  /**
   * Stop the cleanup task
   */
  stopCleanupTask() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
      this.logger.log('Data retention cleanup task stopped');
    }
  }

  /**
   * Run the cleanup process for all accounts
   */
  async runCleanup() {
    try {
      this.logger.log('Running data retention cleanup for all accounts...');

      // Get all WhatsApp accounts
      const accounts = await this.prisma.whatsAppAccount.findMany({
        select: { id: true, name: true, userId: true },
      });

      let totalDeletedMessages = 0;
      let totalDeletedLogs = 0;

      // Run cleanup for each account with their specific retention settings
      for (const account of accounts) {
        try {
          const config = await this.appConfigService.getConfig(account.id);
          const retentionDays = config.retentionDays;

          const cutoffDate = new Date();
          cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

          this.logger.log(`Cleaning up account ${account.id} (${account.name}) data (retention: ${retentionDays} days)...`);

          // Clean up old messages for this account (cascade will delete related detections)
          const deletedMessages = await this.prisma.message.deleteMany({
            where: {
              accountId: account.id,
              createdAt: {
                lt: cutoffDate,
              },
            },
          });

          // Clean up old forward logs for this account
          const deletedLogs = await this.prisma.forwardLog.deleteMany({
            where: {
              accountId: account.id,
              timestamp: {
                lt: cutoffDate,
              },
            },
          });

          totalDeletedMessages += deletedMessages.count;
          totalDeletedLogs += deletedLogs.count;

          this.logger.log(
            `Account ${account.id} (${account.name}) cleanup: deleted ${deletedMessages.count} messages, ${deletedLogs.count} forward logs`
          );
        } catch (accountError) {
          this.logger.error(`Error cleaning up data for account ${account.id}: ${accountError.message}`, accountError.stack);
          // Continue with other accounts
        }
      }

      this.logger.log(
        `Total cleanup complete: deleted ${totalDeletedMessages} messages, ${totalDeletedLogs} forward logs across ${accounts.length} accounts`
      );
    } catch (error) {
      this.logger.error(`Error during cleanup: ${error.message}`, error.stack);
    }
  }

  /**
   * Manual trigger for cleanup (useful for testing)
   */
  async triggerCleanup() {
    this.logger.log('Manual cleanup triggered');
    await this.runCleanup();
  }

  /**
   * Get statistics on data to be cleaned up across all accounts
   */
  async getCleanupStats() {
    try {
      // Get all WhatsApp accounts
      const accounts = await this.prisma.whatsAppAccount.findMany({
        select: { id: true, name: true, userId: true },
      });

      const accountStats = [];
      let totalMessagesToDelete = 0;
      let totalLogsToDelete = 0;
      let totalMessages = 0;
      let totalLogs = 0;

      // Calculate stats for each account
      for (const account of accounts) {
        try {
          const config = await this.appConfigService.getConfig(account.id);
          const retentionDays = config.retentionDays;

          const cutoffDate = new Date();
          cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

          const messagesToDelete = await this.prisma.message.count({
            where: {
              accountId: account.id,
              createdAt: {
                lt: cutoffDate,
              },
            },
          });

          const logsToDelete = await this.prisma.forwardLog.count({
            where: {
              accountId: account.id,
              timestamp: {
                lt: cutoffDate,
              },
            },
          });

          const accountMessages = await this.prisma.message.count({
            where: { accountId: account.id },
          });

          const accountLogs = await this.prisma.forwardLog.count({
            where: { accountId: account.id },
          });

          totalMessagesToDelete += messagesToDelete;
          totalLogsToDelete += logsToDelete;
          totalMessages += accountMessages;
          totalLogs += accountLogs;

          accountStats.push({
            accountId: account.id,
            accountName: account.name,
            userId: account.userId,
            retentionDays,
            cutoffDate,
            messagesToDelete,
            logsToDelete,
            totalMessages: accountMessages,
            totalLogs: accountLogs,
            messagesRetained: accountMessages - messagesToDelete,
            logsRetained: accountLogs - logsToDelete,
          });
        } catch (accountError) {
          this.logger.error(`Error getting stats for account ${account.id}: ${accountError.message}`);
          // Continue with other accounts
        }
      }

      return {
        accountStats,
        totals: {
          messagesToDelete: totalMessagesToDelete,
          logsToDelete: totalLogsToDelete,
          totalMessages,
          totalLogs,
          messagesRetained: totalMessages - totalMessagesToDelete,
          logsRetained: totalLogs - totalLogsToDelete,
        },
      };
    } catch (error) {
      this.logger.error(`Error getting cleanup stats: ${error.message}`, error.stack);
      throw error;
    }
  }
}

