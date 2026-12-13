import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service';
import { LocalMediaService } from '../media-storage/local-media.service';
import { ConfigService as AppConfigService } from '../config/config.service';

@Injectable()
export class CleanupService {
  private readonly logger = new Logger(CleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly localMediaService: LocalMediaService,
    private readonly appConfigService: AppConfigService,
  ) {}

  /**
   * Runs daily at 2:00 AM to clean up old messages per user's retention settings
   * Cron expression: '0 2 * * *' means:
   * - 0: At minute 0
   * - 2: At hour 2 (2:00 AM)
   * - *: Every day of the month
   * - *: Every month
   * - *: Every day of the week
   */
  @Cron('0 2 * * *', {
    name: 'cleanup-old-messages',
    timeZone: 'UTC', // Adjust timezone as needed
  })
  async cleanupOldMessages() {
    this.logger.log('Starting cleanup of old messages based on per-account retention settings...');

    try {
      // Get all accounts with their retention settings
      const accounts = await this.prisma.whatsAppAccount.findMany({
        select: {
          id: true,
          userId: true,
          name: true,
          AppConfig: {
            select: {
              retentionDays: true,
            },
          },
        },
      });

      let totalMessagesDeleted = 0;
      let totalMediaDeleted = 0;

      // Process each account
      for (const account of accounts) {
        const retentionDays = account.AppConfig?.retentionDays || 15;
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

        this.logger.log(`Processing cleanup for account ${account.id} (${account.name}) with ${retentionDays} days retention...`);

        // Get messages with media files to delete
        const messagesWithMedia = await this.prisma.message.findMany({
          where: {
            accountId: account.id,
            createdAt: {
              lt: cutoffDate,
            },
            hasMedia: true,
            mediaKey: {
              not: null,
            },
          },
          select: {
            mediaKey: true,
          },
        });

        // Delete media files from local storage
        const mediaKeys = messagesWithMedia
          .map((m) => m.mediaKey)
          .filter((key): key is string => key !== null);

        let mediaDeletedCount = 0;
        if (mediaKeys.length > 0) {
          this.logger.log(`Deleting ${mediaKeys.length} media files for account ${account.id}...`);
          mediaDeletedCount = await this.localMediaService.deleteMediaBatch(mediaKeys);
          totalMediaDeleted += mediaDeletedCount;
        }

        // Delete messages older than retention period
        // Cascade deletes will automatically remove related Detection and VideoForward records
        const result = await this.prisma.message.deleteMany({
          where: {
            accountId: account.id,
            createdAt: {
              lt: cutoffDate,
            },
          },
        });

        totalMessagesDeleted += result.count;

        this.logger.log(
          `Account ${account.id}: Deleted ${result.count} messages and ${mediaDeletedCount} media files older than ${cutoffDate.toISOString()}`,
        );
      }

      this.logger.log(
        `Cleanup complete: Deleted ${totalMessagesDeleted} messages and ${totalMediaDeleted} media files across all accounts`,
      );

      return {
        success: true,
        totalMessagesDeleted,
        totalMediaDeleted,
        accountsProcessed: accounts.length,
      };
    } catch (error) {
      this.logger.error('Failed to cleanup old messages', error);
      throw error;
    }
  }

  /**
   * Manual cleanup method that can be called via API or for testing
   * @param daysOld Optional override for retention days (uses DB config by default)
   * @param userId Required user ID - always scoped to authenticated user
   * @param accountId Optional account ID - if provided, only cleans up this account
   */
  async manualCleanup(daysOld: number | undefined, userId: string, accountId?: string) {
    this.logger.log(`Starting manual cleanup for user ${userId}${accountId ? ` (account ${accountId})` : ' (all accounts)'}...`);

    try {
      // SECURITY: userId is now required - no more processing all users
      const accounts = await this.prisma.whatsAppAccount.findMany({
        where: {
          userId,
          ...(accountId && { id: accountId }),
        },
        select: {
          id: true,
          name: true,
          AppConfig: {
            select: {
              retentionDays: true,
            },
          },
        },
      });

      let totalMessagesDeleted = 0;
      let totalMediaDeleted = 0;

      // Process each account
      for (const account of accounts) {
        // Use override if provided, otherwise use account's config
        const retentionDays = daysOld ?? account.AppConfig?.retentionDays ?? 15;
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

        this.logger.log(`Processing manual cleanup for account ${account.id} (${account.name}) with ${retentionDays} days retention...`);

        // Get messages with media files to delete
        const messagesWithMedia = await this.prisma.message.findMany({
          where: {
            accountId: account.id,
            createdAt: {
              lt: cutoffDate,
            },
            hasMedia: true,
            mediaKey: {
              not: null,
            },
          },
          select: {
            mediaKey: true,
          },
        });

        // Delete media files from local storage
        const mediaKeys = messagesWithMedia
          .map((m) => m.mediaKey)
          .filter((key): key is string => key !== null);

        let mediaDeletedCount = 0;
        if (mediaKeys.length > 0) {
          this.logger.log(`Deleting ${mediaKeys.length} media files for account ${account.id}...`);
          mediaDeletedCount = await this.localMediaService.deleteMediaBatch(mediaKeys);
          totalMediaDeleted += mediaDeletedCount;
        }

        // Delete messages older than retention period
        const result = await this.prisma.message.deleteMany({
          where: {
            accountId: account.id,
            createdAt: {
              lt: cutoffDate,
            },
          },
        });

        totalMessagesDeleted += result.count;

        this.logger.log(
          `Account ${account.id}: Deleted ${result.count} messages and ${mediaDeletedCount} media files older than ${cutoffDate.toISOString()}`,
        );
      }

      this.logger.log(
        `Manual cleanup complete: Deleted ${totalMessagesDeleted} messages and ${totalMediaDeleted} media files`,
      );

      return {
        success: true,
        totalMessagesDeleted,
        totalMediaDeleted,
        accountsProcessed: accounts.length,
      };
    } catch (error) {
      this.logger.error('Failed to perform manual cleanup', error);
      throw error;
    }
  }

  /**
   * Get statistics about messages that would be deleted for a specific user
   * @param userId Required user ID - always scoped to authenticated user
   * @param accountId Optional account ID - if provided, only returns stats for this account
   */
  async getCleanupStats(userId: string, accountId?: string) {
    try {
      // SECURITY: userId is now required - no more processing all users
      const accounts = await this.prisma.whatsAppAccount.findMany({
        where: {
          userId,
          ...(accountId && { id: accountId }),
        },
        select: {
          id: true,
          name: true,
          AppConfig: {
            select: {
              retentionDays: true,
            },
          },
        },
      });

      const stats = [];

      for (const account of accounts) {
        const retentionDays = account.AppConfig?.retentionDays || 15;
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

        // OPTIMIZED: Use single raw query with conditional aggregation
        // This gets both counts in ONE database roundtrip instead of two
        // SQLite compatible: removed ::bigint casts and quotes
        const result = await this.prisma.$queryRaw<Array<{ totalCount: number; mediaCount: number }>>`
          SELECT
            COUNT(*) AS totalCount,
            COUNT(CASE WHEN hasMedia = 1 AND mediaKey IS NOT NULL THEN 1 END) AS mediaCount
          FROM Message
          WHERE accountId = ${account.id}
            AND createdAt < ${cutoffDate}
        `;

        const totalCount = Number(result[0]?.totalCount || 0);
        const mediaCount = Number(result[0]?.mediaCount || 0);

        stats.push({
          accountId: account.id,
          accountName: account.name,
          retentionDays,
          cutoffDate,
          messagesToDelete: totalCount,
          mediaFilesToDelete: mediaCount,
        });
      }

      return {
        accounts: stats,
        totalMessages: stats.reduce((sum, s) => sum + s.messagesToDelete, 0),
        totalMedia: stats.reduce((sum, s) => sum + s.mediaFilesToDelete, 0),
      };
    } catch (error) {
      this.logger.error('Failed to get cleanup stats', error);
      throw error;
    }
  }
}

