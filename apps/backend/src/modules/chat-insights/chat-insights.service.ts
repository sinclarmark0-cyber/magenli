import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface CreateChatInsightDto {
  accountId: string;
  chatId: string;
  chatType?: string;
  sentimentScore?: number;
  positiveCount?: number;
  neutralCount?: number;
  negativeCount?: number;
  sentimentTrend?: string;
  topics?: string;
  topicCount?: number;
  relationshipType?: string;
  communicationPattern?: string;
  avgResponseTime?: number;
  messageBalance?: string;
  relationshipNote?: string;
  language?: string;
}

export interface UpdateChatInsightDto {
  chatType?: string;
  sentimentScore?: number;
  positiveCount?: number;
  neutralCount?: number;
  negativeCount?: number;
  sentimentTrend?: string;
  topics?: string;
  topicCount?: number;
  relationshipType?: string;
  communicationPattern?: string;
  avgResponseTime?: number;
  messageBalance?: string;
  relationshipNote?: string;
  language?: string;
}

export interface ChatInsight {
  accountId: string;
  chatId: string;
  chatType?: string;
  sentimentScore?: number;
  positiveCount?: number;
  neutralCount?: number;
  negativeCount?: number;
  sentimentTrend?: string;
  topics?: string;
  topicCount?: number;
  relationshipType?: string;
  communicationPattern?: string;
  avgResponseTime?: number;
  messageBalance?: string;
  relationshipNote?: string;
  language?: string;
  lastUpdated?: Date;
  lastAnalyzed?: Date;
}

@Injectable()
export class ChatInsightsService {
  private readonly logger = new Logger(ChatInsightsService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Get all chat insights for a specific account
   * @param accountId The account ID to get insights for
   * @returns Array of all ChatInsights for account
   */
  async findAllByAccount(accountId: string): Promise<ChatInsight[]> {
    try {
      this.logger.log(`[findAllByAccount] Fetching insights for account ${accountId}`);

      const insights = await this.prisma.chatInsights.findMany({
        where: { accountId },
        orderBy: {
          lastAnalyzed: 'desc',
        },
      });

      this.logger.log(`[findAllByAccount] Found ${insights.length} insights for account ${accountId}`);
      return insights;
    } catch (error: any) {
      this.logger.error(`[findAllByAccount] ERROR: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Get a specific chat insight by account and chat ID
   * @param accountId The account ID
   * @param chatId The chat ID
   * @returns ChatInsight or null if not found
   */
  async findByChat(accountId: string, chatId: string): Promise<ChatInsight | null> {
    try {
      this.logger.log(`[findByChat] Fetching insight for account ${accountId}, chat ${chatId}`);

      const insight = await this.prisma.chatInsights.findUnique({
        where: {
          accountId_chatId: {
            accountId,
            chatId,
          },
        },
      });

      this.logger.log(`[findByChat] Found ${insight ? 'insight' : 'no insight'} for chat ${chatId}`);
      return insight;
    } catch (error: any) {
      this.logger.error(`[findByChat] ERROR: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Create a new chat insight
   * @param data The insight data to create
   * @returns The created ChatInsight
   */
  async create(data: CreateChatInsightDto): Promise<ChatInsight> {
    try {
      this.logger.log(`[create] Creating insight for account ${data.accountId}, chat ${data.chatId}`);

      const insight = await this.prisma.chatInsights.create({
        data: {
          accountId: data.accountId,
          chatId: data.chatId,
          chatType: data.chatType,
          sentimentScore: data.sentimentScore,
          positiveCount: data.positiveCount,
          neutralCount: data.neutralCount,
          negativeCount: data.negativeCount,
          sentimentTrend: data.sentimentTrend,
          topics: data.topics,
          topicCount: data.topicCount,
          relationshipType: data.relationshipType,
          communicationPattern: data.communicationPattern,
          avgResponseTime: data.avgResponseTime,
          messageBalance: data.messageBalance,
          relationshipNote: data.relationshipNote,
          language: data.language,
        },
      });

      this.logger.log(`[create] Created insight for account ${data.accountId}, chat ${data.chatId}`);
      return insight;
    } catch (error: any) {
      this.logger.error(`[create] ERROR: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Update an existing chat insight
   * @param accountId The account ID
   * @param chatId The chat ID
   * @param data The insight data to update
   * @returns The updated ChatInsight
   */
  async update(accountId: string, chatId: string, data: UpdateChatInsightDto): Promise<ChatInsight> {
    try {
      this.logger.log(`[update] Updating insight for account ${accountId}, chat ${chatId}`);

      const insight = await this.prisma.chatInsights.update({
        where: {
          accountId_chatId: {
            accountId,
            chatId,
          },
        },
        data: {
          ...data,
          lastUpdated: new Date(),
        },
      });

      this.logger.log(`[update] Updated insight for account ${accountId}, chat ${chatId}`);
      return insight;
    } catch (error: any) {
      this.logger.error(`[update] ERROR: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Delete a chat insight
   * @param accountId The account ID
   * @param chatId The chat ID
   * @returns The deleted ChatInsight (accountId, chatId only - no separate id field)
   */
  async delete(accountId: string, chatId: string): Promise<{ accountId: string; chatId: string }> {
    try {
      this.logger.log(`[delete] Deleting insight for account ${accountId}, chat ${chatId}`);

      await this.prisma.chatInsights.delete({
        where: {
          accountId_chatId: {
            accountId,
            chatId,
          },
        },
      });

      this.logger.log(`[delete] Deleted insight for chat ${chatId}`);
      return { accountId, chatId };
    } catch (error: any) {
      this.logger.error(`[delete] ERROR: ${error.message}`, error.stack);
      throw error;
    }
  }
}
