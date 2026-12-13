import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Feedback, isValidFeedback } from '../../shared/prisma-types';

@Injectable()
export class DetectionService {
  private readonly logger = new Logger(DetectionService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Get paginated detections list for a specific user and optionally a specific account
   */
  async getDetections(userId: string, page: number = 1, limit: number = 20, category?: string, accountId?: string, chatId?: string) {
    this.logger.log(`[getDetections] Starting for user ${userId}, account ${accountId || 'all'}, page ${page}, limit ${limit}, category ${category || 'all'}, chatId ${chatId || 'all'}`);

    try {
      const skip = (page - 1) * limit;
      const where: any = { userId };

      if (accountId) {
        where.accountId = accountId;
      }

      if (chatId) {
        where.Message = { is: { chatId } };
      }

      if (category) {
        const categories = category.split(',').map(c => c.trim()).filter(Boolean);
        if (categories.length > 0) {
          where.category = categories.length > 1 ? { in: categories } : (categories[0] as any);
        }
      }

      this.logger.log(`[getDetections] Executing findMany and count queries...`);
      const [detections, total] = await Promise.all([
        this.prisma.detection.findMany({
          where,
          include: {
            Message: {
              select: {
                id: true,
                chatId: true,
                senderId: true,
                senderName: true,
                chatName: true,
                timestamp: true,
                type: true,
                content: true,
                revokedOnWhatsAppAt: true,
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
          skip,
          take: limit,
        }).then(result => {
          this.logger.log(`[getDetections] findMany completed: ${result.length} detections`);
          return result;
        }),
        this.prisma.detection.count({ where }).then(result => {
          this.logger.log(`[getDetections] count completed: ${result} total`);
          return result;
        }),
      ]);

      this.logger.log(`[getDetections] Building response...`);
      const response = {
        data: detections,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
      
      this.logger.log(`[getDetections] Response built successfully, returning...`);
      return response;
    } catch (error: any) {
      this.logger.error(`[getDetections] ERROR: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Get the distinct chats (contacts and group chats) that have detections,
   * with a detection count per chat, for the detections page chat filter.
   *
   * Note: when accountId is omitted the result spans all of the user's
   * accounts, so the same chatId on two accounts merges into one entry
   * with a summed detectionCount (and the chatId filter in getDetections
   * would match detections from both accounts). The frontend always sends
   * the x-whatsapp-account-id header, which pins the query to one account.
   */
  async getDetectionChats(userId: string, accountId?: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{ chatId: string; chatName: string | null; detectionCount: bigint }>
    >`
      SELECT m.chatId as chatId, MAX(m.chatName) as chatName, COUNT(*) as detectionCount
      FROM Detection d
      JOIN Message m ON m.id = d.messageId
      WHERE d.userId = ${userId}
        AND (${accountId ?? null} IS NULL OR d.accountId = ${accountId ?? null})
      GROUP BY m.chatId
      ORDER BY detectionCount DESC
    `;

    const chats = rows.map(row => ({
      chatId: row.chatId,
      chatName: row.chatName,
      detectionCount: Number(row.detectionCount),
    }));

    return {
      personalChats: chats.filter(chat => !chat.chatId.includes('@g.us')),
      groupChats: chats.filter(chat => chat.chatId.includes('@g.us')),
    };
  }

  /**
   * Get detection by ID for a specific user
   */
  async getDetectionById(userId: string, id: string) {
    return this.prisma.detection.findFirst({
      where: {
        id,
        userId,
      },
      include: {
        Message: true,
      },
    });
  }

  /**
   * Update parent feedback for a detection.
   * Allowed values are defined by the Feedback enum (CORRECT, FALSE_POSITIVE).
   */
  async updateFeedback(userId: string, id: string, feedback: string) {
    if (!isValidFeedback(feedback)) {
      throw new BadRequestException(
        `Invalid feedback value. Allowed values: ${Feedback.CORRECT}, ${Feedback.FALSE_POSITIVE}`,
      );
    }

    const detection = await this.prisma.detection.findFirst({
      where: { id, userId },
    });

    if (!detection) {
      throw new NotFoundException('Detection not found');
    }

    return this.prisma.detection.update({
      where: { id },
      data: { userFeedback: feedback },
      include: {
        Message: true,
      },
    });
  }

  /**
   * Get analytics data for charts for a specific user and optionally a specific account
   */
  async getAnalytics(userId: string, accountId?: string) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // Wrap queries with additional timeout to prevent hanging
    const queryTimeout = 25000; // 25 seconds (slightly less than statement_timeout)
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`getAnalytics queries exceeded ${queryTimeout}ms timeout`));
      }, queryTimeout);
    });

    // Build base where clause
    const baseWhere: any = {
      userId,
      createdAt: {
        gte: thirtyDaysAgo,
      },
    };
    if (accountId) {
      baseWhere.accountId = accountId;
    }

    const queriesPromise = Promise.all([
      // Detections by category (last 30 days) for this user/account
      this.prisma.detection.groupBy({
        by: ['category'],
        where: baseWhere,
        _count: true,
        _avg: {
          confidence: true,
        },
      }),

      // Daily detection trend (last 30 days) for this user/account
      // SQLite compatible: lowercase date(), no quotes around table/column names
      accountId
        ? this.prisma.$queryRaw`
            SELECT
              date(createdAt) as date,
              COUNT(*) as count,
              AVG(confidence) as avg_confidence
            FROM Detection
            WHERE userId = ${userId}
              AND accountId = ${accountId}
              AND createdAt >= ${thirtyDaysAgo}
            GROUP BY date(createdAt)
            ORDER BY date(createdAt) ASC
          `
        : this.prisma.$queryRaw`
            SELECT
              date(createdAt) as date,
              COUNT(*) as count,
              AVG(confidence) as avg_confidence
            FROM Detection
            WHERE userId = ${userId}
              AND createdAt >= ${thirtyDaysAgo}
            GROUP BY date(createdAt)
            ORDER BY date(createdAt) ASC
          `,

      // Average confidence for this user/account
      this.prisma.detection.aggregate({
        _avg: {
          confidence: true,
        },
        where: baseWhere,
      }),

      // User feedback stats for this user/account
      this.prisma.detection.groupBy({
        by: ['userFeedback'],
        where: {
          ...baseWhere,
          userFeedback: {
            not: null,
          },
        },
        _count: true,
      }),

      // Get first message date to calculate days tracked
      this.prisma.message.aggregate({
        _min: {
          timestamp: true,
        },
        where: accountId ? { accountId } : { userId },
      }),
    ]);

    const [
      detectionsByCategory,
      detectionTrend,
      averageConfidence,
      feedbackStats,
      firstMessage,
    ] = await Promise.race([queriesPromise, timeoutPromise]) as any;

    // Calculate days tracked from first message
    let daysTracked = 0;
    if (firstMessage._min.timestamp) {
      const firstDate = new Date(firstMessage._min.timestamp);
      const today = new Date();
      daysTracked = Math.floor((today.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    }

    return {
      detectionsByCategory: detectionsByCategory.map(item => ({
        category: item.category,
        count: item._count,
        averageConfidence: Math.round(item._avg.confidence || 0),
      })),
      detectionTrend: this.fillDetectionTrendGaps(
        detectionTrend as Array<{ date: string; count: bigint; avg_confidence: number }>,
        thirtyDaysAgo,
      ),
      averageConfidence: Math.round(averageConfidence._avg.confidence || 0),
      feedbackStats: feedbackStats.reduce((acc, item) => {
        if (item.userFeedback) {
          acc[item.userFeedback] = item._count;
        }
        return acc;
      }, {} as Record<string, number>),
      daysTracked,
    };
  }

  /**
   * Fill in missing days in detection trend with zero counts
   */
  private fillDetectionTrendGaps(
    rawData: Array<{ date: string; count: bigint; avg_confidence: number }>,
    startDate: Date,
  ): Array<{ date: string; count: number; avgConfidence: number }> {
    // Create a map of existing data keyed by date string (YYYY-MM-DD)
    const dataMap = new Map<string, { count: number; avgConfidence: number }>();
    for (const item of rawData) {
      // SQLite date() returns YYYY-MM-DD string
      const dateKey = String(item.date);
      dataMap.set(dateKey, {
        count: Number(item.count),
        avgConfidence: Math.round(item.avg_confidence || 0),
      });
    }

    // Generate all dates from startDate to today
    const result: Array<{ date: string; count: number; avgConfidence: number }> = [];
    const today = new Date();
    const current = new Date(startDate);

    while (current <= today) {
      const dateKey = current.toISOString().split('T')[0]; // YYYY-MM-DD
      const existing = dataMap.get(dateKey);

      result.push({
        date: dateKey,
        count: existing?.count ?? 0,
        avgConfidence: existing?.avgConfidence ?? 0,
      });

      current.setDate(current.getDate() + 1);
    }

    return result;
  }
}

