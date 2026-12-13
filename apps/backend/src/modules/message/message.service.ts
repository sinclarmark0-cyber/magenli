import { Injectable, Logger, Inject, NotFoundException } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { PrismaService } from '../../database/prisma.service';
import { MessageType } from '../../shared/prisma-types';
import { randomUUID } from 'crypto';
import { LocalMediaService } from '../media-storage/local-media.service';
import { QueueService } from '../queue/queue.service';
import { ChannelCacheService } from '../whatsapp/channel-cache.service';
import { GroupCacheService } from '../whatsapp/group-cache.service';

export interface CreateMessageDto {
  userId: string;
  accountId: string; // NEW: Multi-account support
  whatsappMessageId: string;
  chatId: string;
  chatName?: string;
  senderId: string;
  senderName: string;
  senderProfilePicUrl?: string | null;
  chatProfilePicUrl?: string | null;
  timestamp: Date;
  type: MessageType;
  content?: string;
  mediaUrl?: string;
  mediaKey?: string;
  hasMedia: boolean;
  chatType?: string;
  fromMe?: boolean;
}

@Injectable()
export class MessageService {
  private readonly logger = new Logger(MessageService.name);

  constructor(
    private prisma: PrismaService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    private localMediaService: LocalMediaService,
    private queueService: QueueService,
    private channelCacheService: ChannelCacheService,
    private groupCacheService: GroupCacheService,
  ) {}

  /**
   * Create a new message in the database
   */
  async createMessage(data: CreateMessageDto) {
    try {
      const chatType = data.chatType || (data.chatId?.includes('@g.us') ? 'GROUP' : 'PRIVATE');
      const message = await this.prisma.message.create({
        data: {
          id: randomUUID(),
          User: {
            connect: { id: data.userId },
          },
          Account: {
            connect: { id: data.accountId },
          },
          updatedAt: new Date(),
          whatsappMessageId: data.whatsappMessageId,
          chatId: data.chatId,
          chatName: data.chatName,
          chatType: chatType,
          senderId: data.senderId,
          senderName: data.senderName,
          senderProfilePicUrl: data.senderProfilePicUrl,
          chatProfilePicUrl: data.chatProfilePicUrl,
          timestamp: data.timestamp,
          type: data.type,
          content: data.content,
          mediaUrl: data.mediaUrl,
          mediaKey: data.mediaKey,
          hasMedia: data.hasMedia,
          isAnalyzed: false,
          fromMe: data.fromMe ?? false,
        },
      });

      const contentPreview = message.content
        ? ` - "${message.content.substring(0, 50)}${message.content.length > 50 ? '...' : ''}"`
        : '';
      this.logger.log(`Created message: ${message.id} (account: ${data.accountId}, WhatsApp ID: ${message.whatsappMessageId})${contentPreview}`);

      // Invalidate statistics cache for this user/account
      await this.invalidateStatsCache(data.userId, data.accountId);

      // Note: User insights cache is now managed by the database with 24-hour TTL
      // No manual invalidation needed - time-based staleness check handles updates

      return message;
    } catch (error) {
      this.logger.error(`Failed to create message: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Check if message already exists by WhatsApp message ID for a specific user
   * This provides proper multi-tenant isolation
   */
  async messageExistsForUser(userId: string, whatsappMessageId: string): Promise<boolean> {
    const message = await this.prisma.message.findFirst({
      where: { 
        userId,
        whatsappMessageId,
      },
      select: { id: true },
    });
    return !!message;
  }

  /**
   * Get message by WhatsApp message ID for a specific user
   * This provides proper multi-tenant isolation
   */
  async getMessageByWhatsAppIdForUser(userId: string, whatsappMessageId: string) {
    return this.prisma.message.findFirst({
      where: {
        userId,
        whatsappMessageId,
      },
    });
  }

  /**
   * Check if message already exists by WhatsApp message ID for a specific account
   * This provides proper multi-account isolation
   */
  async messageExistsForAccount(accountId: string, whatsappMessageId: string): Promise<boolean> {
    const message = await this.prisma.message.findFirst({
      where: {
        accountId,
        whatsappMessageId,
      },
      select: { id: true },
    });
    return !!message;
  }

  /**
   * Get message by WhatsApp message ID for a specific account
   * This provides proper multi-account isolation
   */
  async getMessageByWhatsAppIdForAccount(accountId: string, whatsappMessageId: string) {
    return this.prisma.message.findFirst({
      where: {
        accountId,
        whatsappMessageId,
      },
    });
  }

  /**
   * Get message by ID for a specific user
   */
  async getMessageById(userId: string, id: string) {
    return this.prisma.message.findFirst({
      where: {
        id,
        userId,
      },
      include: {
        Detection: true,
        VideoForward: true,
      },
    });
  }

  /**
   * Get recent messages for context (used in analysis)
   */
  async getContextMessages(chatId: string, beforeTimestamp: Date, limit: number = 20) {
    return this.prisma.message.findMany({
      where: {
        chatId,
        timestamp: {
          lt: beforeTimestamp,
        },
      },
      orderBy: {
        timestamp: 'desc',
      },
      take: limit,
      select: {
        id: true,
        senderName: true,
        content: true,
        type: true,
        timestamp: true,
      },
    });
  }

  /**
   * Update message transcription (for audio messages)
   */
  async updateTranscription(messageId: string, transcription: string) {
    return this.prisma.message.update({
      where: { id: messageId },
      data: {
        content: transcription,
      },
    });
  }

  /**
   * Mark message as analyzed
   */
  async markAsAnalyzed(messageId: string) {
    const message = await this.prisma.message.update({
      where: { id: messageId },
      data: {
        isAnalyzed: true,
      },
      select: { userId: true, accountId: true },
    });

    // Invalidate statistics cache since analyzed count changed
    await this.invalidateStatsCache(message.userId, message.accountId);

    return message;
  }

  /**
   * Mark message as terminally failed. Records the reason in a dedicated
   * column so the original WhatsApp content stays intact and the UI can
   * render the failure status alongside it.
   */
  async markAsFailed(messageId: string, errorMessage?: string) {
    const message = await this.prisma.message.update({
      where: { id: messageId },
      data: {
        isAnalyzed: true,
        failureReason: errorMessage ?? 'Processing error',
      },
      select: { userId: true, accountId: true },
    });

    // Invalidate statistics cache since analyzed count changed
    await this.invalidateStatsCache(message.userId, message.accountId);

    return message;
  }

  /**
   * Helper to invalidate statistics cache for a user/account
   * Called after message creation, deletion, or analysis status change
   */
  private async invalidateStatsCache(userId: string, accountId: string) {
    try {
      // Invalidate both user-level and account-specific cache
      await Promise.all([
        this.cacheManager.del(`stats:${userId}`),
        this.cacheManager.del(`stats:${userId}:${accountId}`),
      ]);
    } catch (error: any) {
      // Don't fail operations if cache invalidation fails
      this.logger.warn(`Failed to invalidate stats cache: ${error.message}`);
    }
  }

  /**
   * Get media stream for a message
   * @param userId User ID (for multi-tenant isolation, or 'internal-service' for internal requests)
   * @param messageId Message ID
   */
  async getMessageMedia(userId: string, messageId: string) {
    // Internal services can access any message (bypass tenant isolation)
    const isInternalService = userId === 'internal-service';
    
    const message = await this.prisma.message.findFirst({
      where: {
        id: messageId,
        // Only filter by userId if not an internal service request
        ...(isInternalService ? {} : { userId: userId }),
      },
    });

    if (!message) {
      this.logger.warn(`[getMessageMedia] Message not found or access denied: ${messageId}, userId: ${userId}`);
      throw new NotFoundException(`Message ${messageId} not found or access denied`);
    }

    if (!message.hasMedia) {
      this.logger.warn(`[getMessageMedia] Message ${messageId} has no media (hasMedia=false)`);
      throw new NotFoundException(`Message ${messageId} has no media`);
    }

    let key = message.mediaKey;
    if (!key && message.mediaUrl) {
       // Extract key from local:// URL or legacy s3:// URL
       if (message.mediaUrl.startsWith('local://')) {
         key = this.localMediaService.extractMediaKey(message.mediaUrl);
         this.logger.debug(`[getMessageMedia] Extracted key from local:// URL: ${key}`);
       } else if (message.mediaUrl.startsWith('s3://')) {
         // Legacy S3 URL - extract key
         const parts = message.mediaUrl.split('/');
         key = parts.slice(3).join('/');
         this.logger.debug(`[getMessageMedia] Extracted key from s3:// URL: ${key}`);
       } else {
         this.logger.warn(`[getMessageMedia] Unknown mediaUrl format: ${message.mediaUrl}`);
       }
    }

    if (!key) {
      this.logger.error(`[getMessageMedia] No media key found for message ${messageId}. mediaKey: ${message.mediaKey}, mediaUrl: ${message.mediaUrl}`);
      throw new NotFoundException(`Media key not found for message ${messageId}`);
    }

    this.logger.debug(`[getMessageMedia] Getting media stream for key: ${key}`);
    return this.localMediaService.getMediaStream(key);
  }

  /**
   * Get dashboard statistics for a specific user and optionally a specific account
   * Implements caching with graceful degradation
   */
  async getStatistics(userId: string, accountId?: string) {
    this.logger.log(`[getStatistics] Starting for user ${userId}, account ${accountId || 'all'}`);

    const cacheKey = accountId ? `stats:${userId}:${accountId}` : `stats:${userId}`;

    try {
      // Try to get from cache first
      const cached = await this.cacheManager.get(cacheKey);
      if (cached) {
        this.logger.log(`[getStatistics] Returning cached data for user ${userId}, account ${accountId || 'all'}`);
        return cached;
      }

      this.logger.log(`[getStatistics] Cache miss, warming up database connection...`);

      // Warmup query to wake up Neon from cold state and establish connection
      await this.prisma.$queryRaw`SELECT 1`;
      this.logger.log(`[getStatistics] Database warmed up, executing parallel queries...`);

      // Increased timeout to 30 seconds to account for Neon cold start + network latency
      const queryTimeout = 30000;
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error(`getStatistics queries exceeded ${queryTimeout}ms timeout`));
        }, queryTimeout);
      });

      // Build base where clause
      const messageWhere: any = { userId };
      const detectionWhere: any = { userId };
      if (accountId) {
        messageWhere.accountId = accountId;
        detectionWhere.accountId = accountId;
      }

      const queriesPromise = Promise.all([
        // Total messages for this user/account
        this.prisma.message.count({
          where: messageWhere,
        }).then(result => {
          this.logger.log(`[getStatistics] totalMessages query completed: ${result}`);
          return result;
        }),

        // Analyzed messages for this user/account
        this.prisma.message.count({
          where: { ...messageWhere, isAnalyzed: true },
        }).then(result => {
          this.logger.log(`[getStatistics] analyzedMessages query completed: ${result}`);
          return result;
        }),

        // Total detections for this user/account
        this.prisma.detection.count({
          where: detectionWhere,
        }).then(result => {
          this.logger.log(`[getStatistics] detections query completed: ${result}`);
          return result;
        }),

        // Messages by type for this user/account
        this.prisma.message.groupBy({
          by: ['type'],
          where: messageWhere,
          _count: true,
        }).then(result => {
          this.logger.log(`[getStatistics] messagesByType query completed: ${result.length} types`);
          return result;
        }),

        // Detections by category for this user/account
        this.prisma.detection.groupBy({
          by: ['category'],
          where: detectionWhere,
          _count: true,
        }).then(result => {
          this.logger.log(`[getStatistics] detectionsByCategory query completed: ${result.length} categories`);
          return result;
        }),

        // Recent detections (last 7 days) for this user/account
        this.prisma.detection.findMany({
          where: {
            ...detectionWhere,
            createdAt: {
              gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
            },
          },
          include: {
            Message: {
              select: {
                senderName: true,
                chatName: true,
                timestamp: true,
                type: true,
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
          take: 10,
        }).then(result => {
          this.logger.log(`[getStatistics] recentDetections query completed: ${result.length} detections`);
          return result;
        }),
      ]);

      // Type for the statistics query results
      type StatsQueryResults = [
        number,  // totalMessages
        number,  // analyzedMessages
        number,  // detections
        { type: MessageType; _count: number }[],  // messagesByType
        { category: string; _count: number }[],  // detectionsByCategory
        any[],  // recentDetections (complex type with Message include)
      ];

      const [
        totalMessages,
        analyzedMessages,
        detections,
        messagesByType,
        detectionsByCategory,
        recentDetections,
      ] = await Promise.race([queriesPromise, timeoutPromise]) as StatsQueryResults;
      
      this.logger.log(`[getStatistics] All queries completed, building response...`);

      const response = {
        totalMessages,
        analyzedMessages,
        pendingAnalysis: totalMessages - analyzedMessages,
        totalDetections: detections,
        messagesByType: messagesByType.reduce((acc, item) => {
          acc[item.type] = item._count;
          return acc;
        }, {} as Record<string, number>),
        detectionsByCategory: detectionsByCategory.reduce((acc, item) => {
          acc[item.category] = item._count;
          return acc;
        }, {} as Record<string, number>),
        recentDetections,
      };
      
      // Cache the response for 2 minutes to reduce frequency of slow queries
      await this.cacheManager.set(cacheKey, response, 120000);
      
      this.logger.log(`[getStatistics] Response built and cached successfully`);
      return response;
    } catch (error: any) {
      this.logger.error(`[getStatistics] ERROR: ${error.message}`, error.stack);
      
      // Graceful degradation: try to return stale cached data
      const staleCached = await this.cacheManager.get(cacheKey) as any;
      if (staleCached) {
        this.logger.warn(`[getStatistics] Returning stale cached data due to error`);
        return {
          ...(staleCached as object),
          stale: true,
          error: 'Data may be outdated due to query timeout'
        };
      }
      
      // If no cache available, throw the error
      throw error;
    }
  }

  private transformMessages(messages: any[]) {
    return messages.map((message) => {
      const { Detection, ...rest } = message;
      return { ...rest, detection: Detection || undefined };
    });
  }

  private buildPaginatedResponse<T>(data: T[], total: number, page: number, limit: number) {
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  private async getGroupedMessages(
    where: any,
    groupByField: 'chatId' | 'chatType',
    page: number,
    limit: number,
  ) {
    const skip = (page - 1) * limit;

    const [groups, totalGroupsResult] = await Promise.all([
      this.prisma.message.groupBy({
        by: [groupByField],
        where,
        _max: { timestamp: true },
        orderBy: { _max: { timestamp: 'desc' } },
        skip,
        take: limit,
      }),
      this.prisma.message.groupBy({
        by: [groupByField],
        where,
        _count: { [groupByField]: true },
      }),
    ]);

    this.logger.log(`[getMessages] ${groupByField} groupBy completed: ${groups.length}, total groups: ${totalGroupsResult.length}`);

    const groupValues = groups.map(g => (g as any)[groupByField]);
    const total = totalGroupsResult.length;

    let messages: any[] = [];
    if (groupValues.length > 0) {
      messages = await this.prisma.message.findMany({
        where: { ...where, [groupByField]: { in: groupValues } },
        include: { Detection: true },
        orderBy: { timestamp: 'desc' },
      });
      this.logger.log(`[getMessages] findMany for ${groupByField} completed: ${messages.length} messages`);
    }

    return this.buildPaginatedResponse(this.transformMessages(messages), total, page, limit);
  }

  /**
   * Get paginated messages list for a specific user and optionally a specific account.
   * When viewMode is 'byChat' or 'byType', paginates by unique groups instead of individual messages.
   */
  async getMessages(
    userId: string,
    page: number = 1,
    limit: number = 20,
    type?: string,
    search?: string,
    accountId?: string,
    viewMode?: string,
    chatId?: string,
    hasDetection?: boolean,
    sentiment?: string,
  ) {
    this.logger.log(
      `[getMessages] Starting for user ${userId}, account ${accountId || 'all'}, page ${page}, limit ${limit}, viewMode ${viewMode || 'flat'}, chatId ${chatId || 'all'}, hasDetection ${hasDetection ?? 'any'}, sentiment ${sentiment ?? 'any'}`,
    );

    try {
      const skip = (page - 1) * limit;
      const where: any = { userId };
      if (accountId) where.accountId = accountId;
      if (chatId) where.chatId = chatId;
      if (type) where.type = type as any;
      if (hasDetection) {
        where.Detection = { isNot: null };
      }
      if (sentiment) {
        where.sentiment = sentiment;
      }
      if (search?.trim()) {
        where.OR = [
          { senderName: { contains: search } },
          { chatName: { contains: search } },
          { content: { contains: search } },
        ];
      }

      if (viewMode === 'byChat' || viewMode === 'byType') {
        const groupByField = viewMode === 'byChat' ? 'chatId' : 'chatType';
        return this.getGroupedMessages(where, groupByField as 'chatId' | 'chatType', page, limit);
      }

      const [messages, total] = await Promise.all([
        this.prisma.message.findMany({
          where,
          include: { Detection: true },
          orderBy: { timestamp: 'desc' },
          skip,
          take: limit,
        }).then(result => {
          this.logger.log(`[getMessages] findMany completed: ${result.length} messages`);
          return result;
        }),
        this.prisma.message.count({ where }).then(result => {
          this.logger.log(`[getMessages] count completed: ${result} total`);
          return result;
        }),
      ]);

      return this.buildPaginatedResponse(this.transformMessages(messages), total, page, limit);
    } catch (error: any) {
      this.logger.error(`[getMessages] ERROR: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Delete all messages for a specific user and optionally a specific account.
   * Also deletes derived insight and behavioral analysis data because it is
   * computed from the message history.
   */
  async deleteAllMessages(userId: string, accountId?: string) {
    this.logger.log(`[deleteAllMessages] Starting deletion for user ${userId}, account ${accountId || 'all'}`);

    try {
      // Build where clause
      const where: any = { userId };
      if (accountId) {
        where.accountId = accountId;
      }

      // Determine which account-derived insight tables to clear
      const accountIds = accountId
        ? [accountId]
        : (await this.prisma.whatsAppAccount.findMany({
            where: { userId },
            select: { id: true },
          })).map((a) => a.id);

      // Get all messages with media first to clean up media files
      const messagesWithMedia = await this.prisma.message.findMany({
        where: {
          ...where,
          hasMedia: true,
          mediaKey: {
            not: null,
          },
        },
        select: {
          id: true,
          mediaKey: true,
        },
      });

      this.logger.log(`[deleteAllMessages] Found ${messagesWithMedia.length} messages with media to clean up`);

      // Delete media files
      let deletedMediaCount = 0;
      for (const message of messagesWithMedia) {
        if (message.mediaKey) {
          try {
            await this.localMediaService.deleteMedia(message.mediaKey);
            deletedMediaCount++;
          } catch (error: any) {
            this.logger.warn(`[deleteAllMessages] Failed to delete media for message ${message.id}: ${error.message}`);
          }
        }
      }

      this.logger.log(`[deleteAllMessages] Deleted ${deletedMediaCount} media files`);

      // Delete all messages (cascade will delete related detections and video forwards)
      const result = await this.prisma.message.deleteMany({
        where,
      });

      this.logger.log(`[deleteAllMessages] Deleted ${result.count} messages for user ${userId}, account ${accountId || 'all'}`);

      // Delete derived insight and behavioral analysis data
      const [
        chatInsightsResult,
        behavioralAlertsResult,
        timelineSnapshotsResult,
        timelineAnomaliesResult,
        userInsightsCacheResult,
      ] = await this.prisma.$transaction([
        this.prisma.chatInsights.deleteMany({ where: { accountId: { in: accountIds } } }),
        this.prisma.behavioralAlert.deleteMany({ where: { accountId: { in: accountIds } } }),
        this.prisma.timelineSnapshot.deleteMany({ where: { accountId: { in: accountIds } } }),
        this.prisma.timelineAnomaly.deleteMany({ where: { accountId: { in: accountIds } } }),
        this.prisma.userInsightsCache.deleteMany({ where: { userId, ...(accountId && { accountId }) } }),
      ]);

      this.logger.log(
        `[deleteAllMessages] Deleted insights/behavioral data for user ${userId}: ` +
          `${chatInsightsResult.count} chat insights, ${behavioralAlertsResult.count} behavioral alerts, ` +
          `${timelineSnapshotsResult.count} timeline snapshots, ${timelineAnomaliesResult.count} timeline anomalies, ` +
          `${userInsightsCacheResult.count} user insights cache entries`,
      );

      // Clear channel and group caches for all affected accounts
      let deletedChannelsCount = 0;
      let deletedGroupsCount = 0;
      for (const id of accountIds) {
        deletedChannelsCount += await this.channelCacheService.clearAccountCache(id);
        deletedGroupsCount += await this.groupCacheService.clearAccountCache(id);
      }

      this.logger.log(
        `[deleteAllMessages] Cleared channel/group caches for user ${userId}: ` +
          `${deletedChannelsCount} channel entries, ${deletedGroupsCount} group entries`,
      );

      // Clear the statistics cache - always invalidate user-level cache
      // since it aggregates all accounts
      await this.cacheManager.del(`stats:${userId}`);
      if (accountId) {
        // Also invalidate account-specific cache
        await this.cacheManager.del(`stats:${userId}:${accountId}`);
      }
      this.logger.log(`[deleteAllMessages] Cleared statistics cache`);

      return {
        success: true,
        deletedCount: result.count,
        deletedMediaCount,
        deletedChatInsightsCount: chatInsightsResult.count,
        deletedBehavioralAlertsCount: behavioralAlertsResult.count,
        deletedTimelineSnapshotsCount: timelineSnapshotsResult.count,
        deletedTimelineAnomaliesCount: timelineAnomaliesResult.count,
        deletedUserInsightsCacheCount: userInsightsCacheResult.count,
        deletedChannelsCount,
        deletedGroupsCount,
        message: `Successfully deleted ${result.count} messages and ${deletedMediaCount} media files, removed all associated insights and behavioral analysis, and cleared ${deletedChannelsCount} channel entries and ${deletedGroupsCount} group entries`,
      };
    } catch (error: any) {
      this.logger.error(`[deleteAllMessages] ERROR: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Get count of messages that have been pending analysis for longer than specified minutes
   */
  async getStalePendingAnalysis(userId: string, accountId?: string, staleMinutes: number = 5) {
    const staleThreshold = new Date(Date.now() - staleMinutes * 60 * 1000);

    const where: any = {
      userId,
      isAnalyzed: false,
      createdAt: { lt: staleThreshold },
      type: { in: ['TEXT', 'AUDIO', 'IMAGE', 'VIDEO'] }, // Only types that can be analyzed
    };

    if (accountId) {
      where.accountId = accountId;
    }

    const count = await this.prisma.message.count({ where });

    return {
      count,
      staleMinutes,
      threshold: staleThreshold.toISOString(),
    };
  }

  /** True if the account has at least one persisted message. */
  async hasAnyMessages(accountId: string): Promise<boolean> {
    const first = await this.prisma.message.findFirst({
      where: { accountId },
      select: { id: true },
    });
    return first !== null;
  }

  /** Distinct chatIds whose stored chatName is one of the given names. */
  async findChatIdsWithChatNames(accountId: string, chatNames: string[]): Promise<string[]> {
    const rows = await this.prisma.message.findMany({
      where: { accountId, chatName: { in: chatNames } },
      select: { chatId: true },
      distinct: ['chatId'],
    });
    return rows.map((r) => r.chatId);
  }

  /** Rename every message of one chat; returns the number of rows updated. */
  async updateChatNameForChat(
    accountId: string,
    chatId: string,
    chatName: string,
  ): Promise<number> {
    const result = await this.prisma.message.updateMany({
      where: { accountId, chatId },
      data: { chatName },
    });
    return result.count;
  }

  /**
   * Re-trigger analysis for messages that have been pending for longer than specified minutes
   * Returns the number of messages queued for re-analysis
   */
  async retriggerStalePendingAnalysis(userId: string, accountId?: string, staleMinutes: number = 5) {
    const staleThreshold = new Date(Date.now() - staleMinutes * 60 * 1000);

    const where: any = {
      userId,
      isAnalyzed: false,
      createdAt: { lt: staleThreshold },
      type: { in: ['TEXT', 'AUDIO', 'IMAGE', 'VIDEO'] },
    };

    if (accountId) {
      where.accountId = accountId;
    }

    // Get all stale pending messages
    const messages = await this.prisma.message.findMany({
      where,
      select: { id: true, type: true, chatId: true, accountId: true },
    });

    this.logger.log(`[retriggerStalePendingAnalysis] Found ${messages.length} stale pending messages to re-queue`);

    let queued = 0;
    let failed = 0;

    // Re-queue each message to the appropriate analysis queue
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
        this.logger.error(`[retriggerStalePendingAnalysis] Failed to queue message ${message.id}: ${error.message}`);
        failed++;
      }
    }

    this.logger.log(`[retriggerStalePendingAnalysis] Completed: ${queued} queued, ${failed} failed`);

    return {
      success: true,
      total: messages.length,
      queued,
      failed,
      staleMinutes,
    };
  }

  /**
   * Get sentiment summary for a specific chat in a given time period
   * Uses hybrid approach: ChatInsights when available and recent, on-the-fly calculation otherwise
   */
  async getChatSentimentSummary(
    userId: string,
    accountId: string | undefined,
    chatId: string,
    since: Date,
  ): Promise<{
    score: number;
    trend: 'improving' | 'stable' | 'declining' | null;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
  } | null> {
    this.logger.debug(`[getChatSentimentSummary] Getting sentiment for chat ${chatId} since ${since.toISOString()}`);

    // Build where clause for ChatInsights lookup
    const insightsWhere: any = { accountId, chatId };
    if (accountId) {
      insightsWhere.accountId = accountId;
    }

    // Check if ChatInsights exists and is recent (lastAnalyzed >= since)
    const existingInsights = await this.prisma.chatInsights.findFirst({
      where: insightsWhere,
    });

    if (existingInsights?.lastAnalyzed && existingInsights.lastAnalyzed >= since) {
      this.logger.debug(`[getChatSentimentSummary] Using existing ChatInsights for chat ${chatId}`);
      return {
        score: existingInsights.sentimentScore ?? 0,
        trend: (existingInsights.sentimentTrend as any) ?? null,
        positiveCount: existingInsights.positiveCount ?? 0,
        neutralCount: existingInsights.neutralCount ?? 0,
        negativeCount: existingInsights.negativeCount ?? 0,
      };
    }

    // Calculate on-the-fly
    this.logger.debug(`[getChatSentimentSummary] Calculating sentiment on-the-fly for chat ${chatId}`);

    const where: any = {
      userId,
      chatId,
      timestamp: { gte: since },
    };
    if (accountId) {
      where.accountId = accountId;
    }

    // Get all messages in period with their detections
    const messages = await this.prisma.message.findMany({
      where,
      select: {
        id: true,
        type: true,
        isAnalyzed: true,
        Detection: {
          select: {
            category: true,
          },
        },
      },
    });

    // Need at least 5 messages for meaningful sentiment
    if (messages.length < 5) {
      this.logger.debug(`[getChatSentimentSummary] Insufficient messages (${messages.length}) for chat ${chatId}`);
      return null;
    }

    // Categorize messages
    let negativeCount = 0;
    let neutralCount = 0;
    let positiveCount = 0;

    for (const message of messages) {
      // Messages with detections are negative (all categories are harmful)
      if (message.Detection) {
        negativeCount++;
      } else if (message.isAnalyzed) {
        // Analyzed messages without detections are neutral
        neutralCount++;
      } else {
        // Non-analyzed messages (text/image/etc without detection) are considered positive/neutral
        // For this system, we'll count analyzed clean messages as positive (no harmful content found)
        positiveCount++;
      }
    }

    // Calculate sentiment score: -100 (all negative) to +100 (all positive)
    // Formula: ((positive + neutral) - negative) / total * 100
    const total = messages.length;
    const score = Math.round(((positiveCount + neutralCount) - negativeCount) / total * 100);
    const clampedScore = Math.max(-100, Math.min(100, score));

    // Calculate trend by comparing with previous period
    let trend: 'improving' | 'stable' | 'declining' | null = null;
    const periodLength = Date.now() - since.getTime();
    const previousSince = new Date(since.getTime() - periodLength);
    const previousTo = since;

    const previousMessages = await this.prisma.message.findMany({
      where: {
        userId,
        chatId,
        timestamp: {
          gte: previousSince,
          lt: previousTo,
        },
        ...(accountId ? { accountId } : {}),
      },
      select: {
        Detection: {
          select: {
            category: true,
          },
        },
      },
    });

    if (previousMessages.length >= 5) {
      let previousNegative = 0;
      for (const msg of previousMessages) {
        if (msg.Detection) previousNegative++;
      }
      const previousScore = Math.round(
        ((previousMessages.length - previousNegative) - previousNegative) / previousMessages.length * 100
      );

      // Determine trend (higher score = improving)
      const scoreDifference = clampedScore - previousScore;
      if (scoreDifference > 10) {
        trend = 'improving';
      } else if (scoreDifference < -10) {
        trend = 'declining';
      } else {
        trend = 'stable';
      }
    }

    this.logger.debug(
      `[getChatSentimentSummary] Calculated sentiment for chat ${chatId}: score=${clampedScore}, trend=${trend}, ` +
      `positive=${positiveCount}, neutral=${neutralCount}, negative=${negativeCount}`
    );

    return {
      score: clampedScore,
      trend,
      positiveCount,
      neutralCount,
      negativeCount,
    };
  }

  /**
   * Get most active chats (personal and group) for a user/account in a given time period
   */
  async getActiveChats(userId: string, accountId: string | undefined, period: 'day' | 'week' | 'month') {
    this.logger.log(`[getActiveChats] Getting active chats for user ${userId}, account ${accountId || 'all'}, period ${period}`);

    // Calculate the date threshold based on period
    const now = new Date();
    let since: Date;
    switch (period) {
      case 'day':
        since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case 'week':
        since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000); // Default to week
    }

    // Build base where clause
    const baseWhere: any = {
      userId,
      timestamp: { gte: since },
    };
    if (accountId) {
      baseWhere.accountId = accountId;
    }

    // Run parallel queries for personal and group chats
    const [personalChatsGrouped, groupChatsGrouped] = await Promise.all([
      // Personal chats
      this.prisma.message.groupBy({
        by: ['chatId'],
        where: {
          ...baseWhere,
          chatType: 'PRIVATE',
        },
        _count: {
          id: true,
        },
        orderBy: {
          _count: {
            id: 'desc',
          },
        },
        take: 10,
      }),
      // Group chats
      this.prisma.message.groupBy({
        by: ['chatId'],
        where: {
          ...baseWhere,
          chatType: 'GROUP',
        },
        _count: {
          id: true,
        },
        orderBy: {
          _count: {
            id: 'desc',
          },
        },
        take: 10,
      }),
    ]);

    // Helper function to enrich chat data with latest message info and sentiment
    const enrichChatData = async (groupedChats: any[]) => {
      const chatIds = groupedChats.map(c => c.chatId);
      if (chatIds.length === 0) return [];

      // Get latest message for each chat to get names and profile pics
      const latestMessages = await this.prisma.message.findMany({
        where: {
          userId,
          chatId: { in: chatIds },
          ...(accountId ? { accountId } : {}),
        },
        orderBy: { timestamp: 'desc' },
        distinct: ['chatId'],
        select: {
          chatId: true,
          chatName: true,
          chatProfilePicUrl: true,
          senderProfilePicUrl: true,
          chatType: true,
          timestamp: true,
        },
      });

      // Create a map for quick lookup
      const messageMap = new Map(latestMessages.map(m => [m.chatId, m]));

      // Get sentiment for each chat in parallel
      const sentimentPromises = groupedChats.map(async (grouped) => {
        const sentiment = await this.getChatSentimentSummary(userId, accountId, grouped.chatId, since);
        return { chatId: grouped.chatId, sentiment };
      });

      const sentimentResults = await Promise.all(sentimentPromises);
      const sentimentMap = new Map(
        sentimentResults.map(r => [r.chatId, r.sentiment])
      );

      // Combine grouped data with latest message info and sentiment
      return groupedChats.map(grouped => {
        const latestMsg = messageMap.get(grouped.chatId);
        const sentiment = sentimentMap.get(grouped.chatId);
        return {
          chatId: grouped.chatId,
          chatName: latestMsg?.chatName || null,
          profilePicUrl: latestMsg?.chatType === 'GROUP'
            ? latestMsg?.chatProfilePicUrl
            : latestMsg?.senderProfilePicUrl,
          messageCount: grouped._count.id,
          lastMessageAt: latestMsg?.timestamp?.toISOString() || new Date().toISOString(),
          sentiment: sentiment ? {
            score: sentiment.score,
            trend: sentiment.trend,
          } : undefined,
        };
      });
    };

    const [personalChats, groupChats] = await Promise.all([
      enrichChatData(personalChatsGrouped),
      enrichChatData(groupChatsGrouped),
    ]);

    this.logger.log(`[getActiveChats] Found ${personalChats.length} personal chats and ${groupChats.length} group chats`);

    return {
      personalChats,
      groupChats,
      period,
    };
  }

  /**
   * Get user insights - comprehensive AI-powered analysis of user's communication patterns
   * Analyzes messages from past 5 days to provide mood, topics, sentiment, and interaction patterns
   * Uses database cache with 24-hour TTL to reduce API costs
   */
  async getUserInsights(userId: string, accountId: string | undefined, language: string) {
    this.logger.log(`[getUserInsights] Getting user insights for user ${userId}, account ${accountId || 'all'}, language ${language}`);

    // Check database cache first (24-hour TTL)
    try {
      const cached = await this.prisma.userInsightsCache.findUnique({
        where: {
          userId_accountId_language: {
            userId,
            accountId: accountId || null,
            language,
          },
        },
      });

      const staleThreshold = new Date(Date.now() - 24 * 60 * 60 * 1000); // 24 hours ago

      if (cached && cached.lastUpdated > staleThreshold) {
        this.logger.log(`[getUserInsights] Returning cached insights from ${cached.lastUpdated.toISOString()} (less than 24 hours old)`);
        return JSON.parse(cached.insightsData);
      } else if (cached) {
        this.logger.log(`[getUserInsights] Cache is stale (from ${cached.lastUpdated.toISOString()}), regenerating...`);
      }
    } catch (error: any) {
      this.logger.warn(`[getUserInsights] Database cache check failed: ${error.message}`);
    }

    // Calculate 5-day window
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const periodEnd = new Date();

    // Fetch messages from past 5 days
    this.logger.log(`[getUserInsights] Fetching messages from past 5 days...`);
    const messages = await this.prisma.message.findMany({
      where: {
        userId,
        ...(accountId && { accountId }), // Only filter by accountId if provided
        timestamp: { gte: fiveDaysAgo },
      },
      select: {
        id: true,
        chatId: true,
        chatName: true,
        chatType: true,
        senderName: true,
        content: true,
        fromMe: true,
        timestamp: true,
        type: true,
        isAnalyzed: true,
        Detection: { select: { category: true } },
      },
      orderBy: { timestamp: 'desc' },
    });

    this.logger.log(`[getUserInsights] Found ${messages.length} messages from past 5 days`);

    if (messages.length === 0) {
      // Return empty insights structure with topics from ChatInsights
      const emptyInsights = this.getEmptyInsights();
      const chatInsightsTopics = await this.getTopicsFromChatInsights(userId, accountId);
      if (chatInsightsTopics.length > 0) {
        this.logger.log(`[getUserInsights] Enriching empty insights with ${chatInsightsTopics.length} topics from ChatInsights`);
        emptyInsights.topics = chatInsightsTopics;
      }
      return emptyInsights;
    }

    // Sample messages if too many (limit to 500 for AI analysis)
    const MAX_MESSAGES = 500;
    let analysisMessages = messages;

    if (messages.length > MAX_MESSAGES) {
      this.logger.log(`[getUserInsights] Sampling ${MAX_MESSAGES} messages from ${messages.length} for AI analysis`);
      // Sort by timestamp ascending and sample evenly
      const sortedMessages = [...messages].sort((a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );

      analysisMessages = [];
      const step = Math.ceil(sortedMessages.length / MAX_MESSAGES);
      for (let i = 0; i < sortedMessages.length && analysisMessages.length < MAX_MESSAGES; i += step) {
        analysisMessages.push(sortedMessages[i]);
      }
      this.logger.log(`[getUserInsights] Sampled ${analysisMessages.length} messages`);
    }

    // Prepare data for AI analysis
    const analysisData = analysisMessages.map(m => ({
      id: m.id,
      chatId: m.chatId,
      chatName: m.chatName,
      chatType: m.chatType,
      senderName: m.senderName,
      content: m.content,
      fromMe: m.fromMe,
      timestamp: m.timestamp,
      type: m.type,
      hasDetection: !!m.Detection,
    }));

    // Call worker API for AI analysis
    this.logger.log(`[getUserInsights] Calling worker API for AI analysis...`);
    const workerUrl = process.env.WORKER_URL || 'http://localhost:3001';
    const workerInternalKey = process.env.INTERNAL_API_KEY || '';

    try {
      const response = await fetch(`${workerUrl}/worker/analyze-user-insights`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-API-Key': workerInternalKey,
        },
        body: JSON.stringify({
          accountId,
          messages: analysisData,
          language,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Worker API returned ${response.status}: ${errorText}`);
      }

      const insights = await response.json();

      // Add metadata
      const enrichedInsights = {
        ...insights,
        period: {
          start: fiveDaysAgo.toISOString(),
          end: periodEnd.toISOString(),
          days: 5,
        },
        lastUpdated: new Date().toISOString(),
      };

      // Enrich with topics from ChatInsights (replaces AI-generated topics)
      const chatInsightsTopics = await this.getTopicsFromChatInsights(userId, accountId);
      if (chatInsightsTopics.length > 0) {
        this.logger.log(`[getUserInsights] Enriching AI insights with ${chatInsightsTopics.length} topics from ChatInsights`);
        enrichedInsights.topics = chatInsightsTopics;
      }

      // Store in database cache
      try {
        await this.prisma.userInsightsCache.upsert({
          where: {
            userId_accountId_language: {
              userId,
              accountId: accountId || null,
              language,
            },
          },
          create: {
            userId,
            accountId: accountId || null,
            language,
            insightsData: JSON.stringify(enrichedInsights),
            periodStart: fiveDaysAgo,
            periodEnd: periodEnd,
            periodDays: 5,
            lastUpdated: new Date(),
          },
          update: {
            insightsData: JSON.stringify(enrichedInsights),
            periodStart: fiveDaysAgo,
            periodEnd: periodEnd,
            lastUpdated: new Date(),
          },
        });
        this.logger.log(`[getUserInsights] Stored insights in database cache (24-hour TTL)`);
      } catch (error: any) {
        this.logger.warn(`[getUserInsights] Failed to store insights in database: ${error.message}`);
      }

      return enrichedInsights;
    } catch (error: any) {
      this.logger.error(`[getUserInsights] Worker API call failed: ${error.message}`);
      // Return partial insights based on available data with topics from ChatInsights
      const partialInsights = this.getPartialInsights(messages);
      const chatInsightsTopics = await this.getTopicsFromChatInsights(userId, accountId);
      if (chatInsightsTopics.length > 0) {
        this.logger.log(`[getUserInsights] Enriching partial insights with ${chatInsightsTopics.length} topics from ChatInsights`);
        partialInsights.topics = chatInsightsTopics;
      }
      return partialInsights;
    }
  }

  /**
   * Get empty insights structure for users with no messages
   */
  private getEmptyInsights() {
    return {
      mood: {
        primary: 'neutral' as const,
        score: 0,
        trend: 'stable' as const,
      },
      topics: [],
      sentiment: {
        score: 0,
        positiveCount: 0,
        neutralCount: 0,
        negativeCount: 0,
        totalMessages: 0,
        distribution: {
          positive: 0,
          neutral: 0,
          negative: 0,
        },
      },
      interactionPatterns: {
        totalChats: 0,
        mostActiveChats: [],
        messageBalance: {
          userMessages: 0,
          contactMessages: 0,
          userPercentage: 0,
          contactPercentage: 0,
        },
        relationshipTypes: [],
      },
      period: {
        start: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
        end: new Date().toISOString(),
        days: 5,
      },
      lastUpdated: new Date().toISOString(),
    };
  }

  /**
   * Get partial insights based on message metadata (fallback if AI analysis fails)
   */
  private getPartialInsights(messages: any[]) {
    // Calculate basic statistics from messages
    let positiveCount = 0;
    let neutralCount = 0;
    let negativeCount = 0;
    let userMessages = 0;
    let contactMessages = 0;

    const chatCounts = new Map<string, number>();
    const chatSentiments = new Map<string, number[]>();

    for (const message of messages) {
      // Count by sender
      if (message.fromMe) {
        userMessages++;
      } else {
        contactMessages++;
      }

      // Count by chat
      const chatId = message.chatId;
      chatCounts.set(chatId, (chatCounts.get(chatId) || 0) + 1);

      // Simple sentiment based on detection
      if (message.Detection) {
        negativeCount++;
        if (chatSentiments.has(chatId)) {
          chatSentiments.get(chatId)!.push(-50);
        } else {
          chatSentiments.set(chatId, [-50]);
        }
      } else if (message.isAnalyzed) {
        // Analyzed messages without detections are neutral
        neutralCount++;
        if (chatSentiments.has(chatId)) {
          chatSentiments.get(chatId)!.push(0);
        } else {
          chatSentiments.set(chatId, [0]);
        }
      } else {
        // Unanalyzed messages default to positive (benefit of the doubt)
        positiveCount++;
        if (chatSentiments.has(chatId)) {
          chatSentiments.get(chatId)!.push(30);
        } else {
          chatSentiments.set(chatId, [30]);
        }
      }
    }

    const totalMessages = messages.length;
    const totalSentiment = positiveCount * 30 - negativeCount * 50;
    const avgSentiment = totalMessages > 0 ? totalSentiment / totalMessages : 0;

    // Get most active chats
    const mostActiveChats = Array.from(chatCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([chatId, count]) => {
        const sentiments = chatSentiments.get(chatId) || [];
        const avgChatSentiment = sentiments.length > 0
          ? sentiments.reduce((sum, s) => sum + s, 0) / sentiments.length
          : 0;

        return {
          chatId,
          chatName: messages.find(m => m.chatId === chatId)?.chatName || null,
          messageCount: count,
          avgSentiment: avgChatSentiment,
        };
      });

    return {
      mood: {
        primary: avgSentiment > 20 ? 'positive' as const : avgSentiment < -20 ? 'negative' as const : 'neutral' as const,
        score: Math.max(-100, Math.min(100, Math.round(avgSentiment))),
        trend: 'stable' as const,
      },
      topics: [],
      sentiment: {
        score: avgSentiment,
        positiveCount,
        neutralCount,
        negativeCount,
        totalMessages,
        distribution: {
          positive: totalMessages > 0 ? (positiveCount / totalMessages) * 100 : 0,
          neutral: totalMessages > 0 ? (neutralCount / totalMessages) * 100 : 0,
          negative: totalMessages > 0 ? (negativeCount / totalMessages) * 100 : 0,
        },
      },
      interactionPatterns: {
        totalChats: chatCounts.size,
        mostActiveChats,
        messageBalance: {
          userMessages,
          contactMessages,
          userPercentage: totalMessages > 0 ? (userMessages / totalMessages) * 100 : 0,
          contactPercentage: totalMessages > 0 ? (contactMessages / totalMessages) * 100 : 0,
        },
        relationshipTypes: [],
      },
      period: {
        start: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
        end: new Date().toISOString(),
        days: 5,
      },
      lastUpdated: new Date().toISOString(),
    };
  }

  /**
   * Aggregate topics from chats owned by the user, optionally for one account
   * @returns Array of topics with message counts, sorted by count descending
   */
  private async getTopicsFromChatInsights(
    userId: string,
    accountId?: string,
  ): Promise<Array<{ name: string; messageCount: number }>> {
    try {
      const chatInsights = await this.prisma.chatInsights.findMany({
        where: {
          Account: { userId },
          ...(accountId ? { accountId } : {}),
        },
        select: { topics: true },
      });

      const topicMap = new Map<string, number>();
      for (const insight of chatInsights) {
        if (!insight.topics) continue;
        try {
          const topics = JSON.parse(insight.topics);
          if (Array.isArray(topics)) {
            for (const topic of topics) {
              const name = topic.name;
              if (!name) continue;
              topicMap.set(name, (topicMap.get(name) || 0) + (topic.count || 1));
            }
          }
        } catch {
          // Skip invalid JSON
        }
      }

      return Array.from(topicMap.entries())
        .map(([name, messageCount]) => ({ name, messageCount }))
        .sort((a, b) => b.messageCount - a.messageCount)
        .slice(0, 10);
    } catch (error: any) {
      this.logger.warn(`[getTopicsFromChatInsights] Failed to get topics: ${error.message}`);
      return [];
    }
  }
}

