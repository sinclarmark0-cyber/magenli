import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../database/prisma.service';
import { LLMService } from '../services/llm.service';
import { ConfigService as AppConfigService } from '../services/config.service';
import { SqliteQueueService } from '../database/sqlite-queue.service';
import { BaseProcessorService, QueueMessage, BatchProcessingOptions } from './base-processor.service';
import { MAX_HISTORY_MESSAGES_FOR_ANALYSIS } from '@magenli/shared';
import { PROMPT_VERSIONS } from '../services/prompt-generator.service';
import { isBudgetExceededError } from '../services/budget-guard.service';

// Composite version covering all three prompts that contribute to a ChatInsights row.
const CHAT_INSIGHTS_PROMPT_VERSION =
  `sentiment:${PROMPT_VERSIONS.sentiment}|topics:${PROMPT_VERSIONS.topics}|relationship:${PROMPT_VERSIONS.relationship}`;

interface ChatInsightsQueueMessage extends QueueMessage {
  accountId: string;
  chatId?: string;
  /** App UI language from Accept-Language when user triggers generation; batch jobs omit this */
  uiLanguage?: 'en' | 'he' | 'ru';
}

const BATCH_DELAY_MS = 2000; // 2 seconds between chats to prevent rate limiting

@Injectable()
export class InsightsProcessorService extends BaseProcessorService {
  constructor(
    configService: ConfigService,
    sqliteQueue: SqliteQueueService,
    private prisma: PrismaService,
    private llmService: LLMService,
    private appConfigService: AppConfigService,
  ) {
    super(configService, sqliteQueue, InsightsProcessorService.name);
  }

  protected getQueueName(): string {
    return 'chat-insights';
  }

  protected getProcessorName(): string {
    return 'Chat insights processor';
  }

  protected getBatchOptions(): BatchProcessingOptions {
    return {
      batchSize: 1,
      pollingIntervalSeconds: 10,
      maxBackoffSeconds: 60,
      maxConcurrency: 1,
    };
  }

  protected async processSingleMessage(data: QueueMessage): Promise<void> {
    // Cast to ChatInsightsQueueMessage - queue sends { accountId, chatId? }
    const { accountId, chatId, uiLanguage } = data as unknown as ChatInsightsQueueMessage;

    // Get account config to check if chat insights are enabled
    const config = await this.appConfigService.getConfig(accountId);
    if (!config.enableChatInsights) {
      this.logger.debug(`Chat insights disabled for account ${accountId}, skipping`);
      return;
    }

    // Get the WhatsApp account for user identifier (phone number)
    const account = await this.prisma.whatsAppAccount.findUnique({
      where: { id: accountId },
    });

    if (!account) {
      this.logger.warn(`WhatsApp account ${accountId} not found`);
      return;
    }

    if (chatId) {
      // Single chat processing
      await this.processChat(accountId, chatId, account, config, uiLanguage);
    } else {
      // Batch processing - process all chats for this account
      await this.processBatchForAccount(accountId, account, config);
    }
  }

  /**
   * Process all chats for an account (batch mode)
   */
  private async processBatchForAccount(
    accountId: string,
    account: { phoneNumber: string | null; name: string },
    config: { maxHistoryMessages: number },
  ): Promise<void> {
    this.logger.log(`📦 Starting batch processing for account ${accountId}`);

    const chats = await this.getUniqueChats(accountId);

    if (chats.length === 0) {
      this.logger.debug(`No chats found for account ${accountId}, skipping batch`);
      return;
    }

    this.logger.log(`Found ${chats.length} chats to process for account ${accountId}`);

    let processed = 0;
    let failed = 0;

    for (const chat of chats) {
      try {
        await this.processChat(accountId, chat.chatId, account, config, undefined);
        processed++;
        this.logger.debug(`Batch progress: ${processed}/${chats.length} chats processed`);
      } catch (error: any) {
        failed++;
        this.logger.error(`Failed to process chat ${chat.chatId}: ${error.message}`);
        // Continue with other chats - don't fail the entire batch
      }

      // Add delay between chats to prevent rate limiting (except for last chat)
      if (processed + failed < chats.length) {
        await this.delay(BATCH_DELAY_MS);
      }
    }

    this.logger.log(
      `📦 Batch processing complete for account ${accountId}: ${processed} succeeded, ${failed} failed`,
    );
  }

  /**
   * LLM output language: prefer the app UI language; fall back to content detection.
   */
  private resolveLlmLanguage(
    messages: any[],
    uiLanguage?: 'en' | 'he' | 'ru',
  ): 'English' | 'Hebrew' | 'Russian' {
    if (uiLanguage === 'he') return 'Hebrew';
    if (uiLanguage === 'ru') return 'Russian';
    if (uiLanguage === 'en') return 'English';

    const detected = this.detectLanguage(messages);
    if (detected === 'Hebrew') return 'Hebrew';
    if (detected === 'Russian') return 'Russian';
    return 'English';
  }

  private async processChat(
    accountId: string,
    chatId: string,
    account: { phoneNumber: string | null; name: string },
    config: { maxHistoryMessages: number },
    uiLanguage?: 'en' | 'he' | 'ru',
  ): Promise<void> {
    try {
      this.logger.log(`🔍 Processing chat insights for account ${accountId}, chat ${chatId}`);

      // Fetch recent messages for this chat
      const maxMessages = Math.min(
        config.maxHistoryMessages || 300,
        MAX_HISTORY_MESSAGES_FOR_ANALYSIS,
      );
      const messages = await this.getRecentMessages(accountId, chatId, maxMessages);

      if (messages.length === 0) {
        this.logger.debug(`No messages found for chat ${chatId}, skipping insights`);
        return;
      }

      const language = this.resolveLlmLanguage(messages, uiLanguage);

      // User identifier for relationship analysis (phone number or account name)
      const userIdentifier = account.phoneNumber || account.name;

      this.logger.log(`Analyzing ${messages.length} messages for chat ${chatId} (language: ${language})`);

      // Get chat type from the most recent message (used for relationship analysis)
      const chatType = messages[0]?.chatType || null;

      // Run all analyses
      const [sentiment, topics, relationship] = await Promise.all([
        this.llmService.analyzeSentiment(messages, language, accountId),
        this.llmService.summarizeTopics(messages, language, accountId),
        this.llmService.analyzeRelationship(messages, language, userIdentifier, accountId, chatType || undefined),
      ]);

      // Prepare insight data
      const insightData = {
        sentimentScore: sentiment.score,
        positiveCount: sentiment.positiveCount,
        neutralCount: sentiment.neutralCount,
        negativeCount: sentiment.negativeCount,
        sentimentTrend: sentiment.trend,
        topics: JSON.stringify(topics.topics),
        topicCount: topics.topicCount,
        relationshipType: relationship.type,
        communicationPattern: relationship.pattern,
        avgResponseTime: relationship.responseTime,
        messageBalance: relationship.balance
          ? JSON.stringify(relationship.balance)
          : null,
        relationshipNote: relationship.note,
        language,
        chatType,
        lastAnalyzed: new Date(),
        lastUpdated: new Date(),
        promptVersion: CHAT_INSIGHTS_PROMPT_VERSION,
      };

      // Upsert the chat insight (create or update)
      await this.prisma.chatInsights.upsert({
        where: {
          accountId_chatId: {
            accountId,
            chatId,
          },
        },
        create: {
          accountId,
          chatId,
          ...insightData,
        },
        update: insightData,
      });

      if (sentiment.messageSentiments) {
        await this.persistMessageSentiments(accountId, chatId, messages, sentiment.messageSentiments);
      } else {
        // Run produced no usable labels (and the card counts were zeroed) —
        // drop stale labels so the message-level sentiment filter never shows
        // data the insights card doesn't reflect.
        await this.prisma.message.updateMany({
          where: { accountId, chatId, sentiment: { not: null } },
          data: { sentiment: null },
        });
      }

      this.logger.log(`✅ Chat insights saved for account ${accountId}, chat ${chatId}`);
    } catch (error: any) {
      if (isBudgetExceededError(error)) {
        // No retry — budget is gone. PWA banner already lit via BudgetState.
        this.logger.warn(
          `Chat insights skipped for account ${accountId}, chat ${chatId}: budget_exceeded`,
        );
        return;
      }

      this.logger.error(
        `Failed to process chat insights for account ${accountId}, chat ${chatId}: ${error.message}`,
        error.stack,
      );

      // Handle rate limiting
      if (error.status === 429 || error.message?.includes('429')) {
        this.logger.warn('Rate limited by LLM API, will retry');
        throw new Error('Rate limited - will retry');
      }

      // Handle auth errors
      if (error.status === 401 || error.message?.includes('401')) {
        this.logger.error('LLM API authentication failed');
        throw new Error('Authentication failed - will retry');
      }

      // Re-throw for retry
      throw error;
    }
  }

  /**
   * Persist per-message sentiment labels returned by analyzeSentiment.
   * Labels align with the same `messages.slice(-300)` window the sentiment
   * prompt was built from (see LLMService.analyzeSentiment) — keep the two
   * slice expressions identical. Labels outside the analyzed window are
   * cleared so the messages-page sentiment filter matches the card's counts.
   */
  private async persistMessageSentiments(
    accountId: string,
    chatId: string,
    messages: Array<{ id: string }>,
    labels: string[],
  ): Promise<void> {
    const analyzed = messages.slice(-300);
    const analyzedIds: string[] = [];
    const idsByLabel = new Map<string, string[]>();

    analyzed.forEach((message, index) => {
      const label = labels[index];
      if (!label) return;
      analyzedIds.push(message.id);
      const bucket = idsByLabel.get(label) ?? [];
      bucket.push(message.id);
      idsByLabel.set(label, bucket);
    });

    for (const [label, ids] of idsByLabel) {
      await this.prisma.message.updateMany({
        where: { id: { in: ids } },
        data: { sentiment: label },
      });
    }

    await this.prisma.message.updateMany({
      where: { accountId, chatId, id: { notIn: analyzedIds }, sentiment: { not: null } },
      data: { sentiment: null },
    });

    this.logger.debug(`Persisted sentiment labels for ${analyzedIds.length} messages in chat ${chatId}`);
  }

  /**
   * Get all unique chat IDs for an account
   */
  private async getUniqueChats(accountId: string): Promise<{ chatId: string }[]> {
    const result = await this.prisma.message.findMany({
      where: { accountId },
      select: { chatId: true },
      distinct: ['chatId'],
    });
    return result;
  }

  /**
   * Fetch recent messages for a specific chat
   */
  private async getRecentMessages(
    accountId: string,
    chatId: string,
    maxMessages: number,
  ): Promise<any[]> {
    return this.prisma.message.findMany({
      where: {
        accountId,
        chatId,
      },
      orderBy: {
        timestamp: 'desc',
      },
      take: maxMessages,
      select: {
        id: true,
        senderId: true,
        senderName: true,
        content: true,
        type: true,
        timestamp: true,
        chatType: true,
        fromMe: true,
      },
    });
  }

  /**
   * Detect the primary language of the conversation.
   * Heuristic: check for Hebrew (Hebrew block) and Russian (Cyrillic block) characters.
   * If >30% of messages with content contain Hebrew, return 'Hebrew'.
   * Else if >30% contain Cyrillic, return 'Russian'.
   * Else 'English'.
   */
  private detectLanguage(messages: any[]): 'English' | 'Hebrew' | 'Russian' {
    const hebrewPattern = /[\u0590-\u05FF]/;
    const cyrillicPattern = /[\u0400-\u04FF]/;
    let hebrewCount = 0;
    let cyrillicCount = 0;
    let totalWithContent = 0;

    for (const msg of messages.slice(0, 50)) {
      if (msg.content) {
        totalWithContent++;
        if (hebrewPattern.test(msg.content)) {
          hebrewCount++;
        } else if (cyrillicPattern.test(msg.content)) {
          cyrillicCount++;
        }
      }
    }

    if (totalWithContent === 0) return 'English';
    if (hebrewCount / totalWithContent > 0.3) return 'Hebrew';
    if (cyrillicCount / totalWithContent > 0.3) return 'Russian';
    return 'English';
  }

  /**
   * Delay helper for rate limiting
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
