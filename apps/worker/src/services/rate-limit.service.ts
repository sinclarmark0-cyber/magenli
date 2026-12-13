import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { randomUUID } from 'crypto';

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Check if forwarding is allowed based on rate limits for a specific user
   * @param userId The user ID to check rate limits for
   * @param maxForwardsPerHour Maximum forwards allowed per hour
   * @returns true if forwarding is allowed, false otherwise
   */
  async canForward(userId: string, maxForwardsPerHour: number): Promise<boolean> {
    try {
      // Get forwards in the last hour for this user
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      
      const recentForwards = await this.prisma.forwardLog.count({
        where: {
          userId,
          timestamp: {
            gte: oneHourAgo,
          },
        },
      });

      const allowed = recentForwards < maxForwardsPerHour;
      
      if (!allowed) {
        this.logger.warn(
          `Rate limit exceeded for user ${userId}: ${recentForwards}/${maxForwardsPerHour} forwards in the last hour`
        );
      } else {
        this.logger.debug(
          `Rate limit check passed for user ${userId}: ${recentForwards}/${maxForwardsPerHour} forwards in the last hour`
        );
      }

      return allowed;
    } catch (error) {
      this.logger.error(`Error checking rate limit for user ${userId}: ${error.message}`, error.stack);
      // In case of error, allow forwarding to prevent blocking legitimate alerts
      return true;
    }
  }

  /**
   * Log a forward action for a specific user and account
   * @param userId The user ID
   * @param accountId The account ID
   * @param chatId The chat ID where the forward was made
   */
  async logForward(userId: string, accountId: string, chatId: string): Promise<void> {
    try {
      await this.prisma.forwardLog.create({
        data: {
          id: randomUUID(),
          User: {
            connect: { id: userId },
          },
          Account: {
            connect: { id: accountId },
          },
          chatId,
          timestamp: new Date(),
        },
      });

      this.logger.log(`Logged forward for user ${userId} (account ${accountId}) in chat: ${chatId}`);
    } catch (error) {
      this.logger.error(`Failed to log forward for user ${userId}: ${error.message}`, error.stack);
      // Don't throw - logging failure shouldn't block forwarding
    }
  }

  /**
   * Get current forward count for the last hour for a specific user
   * @param userId The user ID to check
   */
  async getCurrentForwardCount(userId: string): Promise<number> {
    try {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      
      return await this.prisma.forwardLog.count({
        where: {
          userId,
          timestamp: {
            gte: oneHourAgo,
          },
        },
      });
    } catch (error) {
      this.logger.error(`Error getting forward count for user ${userId}: ${error.message}`, error.stack);
      return 0;
    }
  }

  /**
   * Clean up old forward logs (older than 7 days) for all users
   */
  async cleanupOldLogs(): Promise<void> {
    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      
      const result = await this.prisma.forwardLog.deleteMany({
        where: {
          timestamp: {
            lt: sevenDaysAgo,
          },
        },
      });

      if (result.count > 0) {
        this.logger.log(`Cleaned up ${result.count} old forward logs`);
      }
    } catch (error) {
      this.logger.error(`Error cleaning up old logs: ${error.message}`, error.stack);
    }
  }
}

