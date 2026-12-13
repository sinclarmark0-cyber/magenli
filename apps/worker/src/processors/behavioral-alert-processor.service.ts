import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../database/prisma.service';
import { LLMService, BehavioralAnalysisResult } from '../services/llm.service';
import { ConfigService as AppConfigService } from '../services/config.service';
import { SqliteQueueService } from '../database/sqlite-queue.service';
import { BaseProcessorService, QueueMessage, BatchProcessingOptions } from './base-processor.service';
import { isValidBehavioralPattern } from '../shared/prisma-types';
import { MAX_HISTORY_MESSAGES_FOR_ANALYSIS, EvidenceItem } from '@magenli/shared';
import { PROMPT_VERSIONS } from '../services/prompt-generator.service';
import { isBudgetExceededError } from '../services/budget-guard.service';

interface BehavioralAnalysisQueueMessage extends QueueMessage {
  accountId: string;
  chatId?: string;
  /**
   * "schedule:weekly" for periodic runs (default when omitted), or
   * "category:<NAME>" for Tier-1 event triggers. Persisted on each
   * resulting BehavioralAlert so the UI can show why analysis ran.
   */
  triggeredBy?: string;
  triggeringMessageId?: string;
  triggeringConfidence?: number;
}

const DEFAULT_TRIGGER = 'schedule:weekly';

const BATCH_DELAY_MS = 3000;

@Injectable()
export class BehavioralAlertProcessorService extends BaseProcessorService {
  constructor(
    configService: ConfigService,
    sqliteQueue: SqliteQueueService,
    private prisma: PrismaService,
    private llmService: LLMService,
    private appConfigService: AppConfigService,
  ) {
    super(configService, sqliteQueue, BehavioralAlertProcessorService.name);
  }

  protected getQueueName(): string {
    return 'behavioral-analysis';
  }

  protected getProcessorName(): string {
    return 'Behavioral alert processor';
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
    const payload = data as unknown as BehavioralAnalysisQueueMessage;
    const { accountId, chatId } = payload;
    const trigger = {
      triggeredBy: payload.triggeredBy ?? DEFAULT_TRIGGER,
      triggeringMessageId: payload.triggeringMessageId ?? null,
      triggeringConfidence: payload.triggeringConfidence ?? null,
    };

    const config = await this.appConfigService.getConfig(accountId);
    if (!config.enableBehavioralAlerts) {
      this.logger.debug(`Behavioral alerts disabled for account ${accountId}, skipping`);
      return;
    }

    const account = await this.prisma.whatsAppAccount.findUnique({
      where: { id: accountId },
    });

    if (!account) {
      this.logger.warn(`WhatsApp account ${accountId} not found`);
      return;
    }

    if (chatId) {
      await this.analyzeChat(accountId, chatId, config, trigger);
    } else {
      await this.analyzeAllChatsForAccount(accountId, config);
    }
  }

  private async analyzeAllChatsForAccount(
    accountId: string,
    config: { behavioralAlertMinMessages: number; maxHistoryMessages: number },
  ): Promise<void> {
    this.logger.log(`Starting behavioral analysis for account ${accountId}`);

    const chats = await this.getChatsWithSufficientMessages(accountId, config.behavioralAlertMinMessages);

    if (chats.length === 0) {
      this.logger.debug(`No chats with sufficient messages for account ${accountId}`);
      return;
    }

    this.logger.log(`Found ${chats.length} chats to analyze for account ${accountId}`);

    let processed = 0;
    let failed = 0;

    // Bulk (account-wide) runs come from the weekly scheduler — tag each chat
    // analysis accordingly so we can tell scheduled rows apart from event-triggered.
    const scheduledTrigger = {
      triggeredBy: DEFAULT_TRIGGER,
      triggeringMessageId: null,
      triggeringConfidence: null,
    };

    for (const chat of chats) {
      try {
        await this.analyzeChat(accountId, chat.chatId, config, scheduledTrigger);
        processed++;
      } catch (error: any) {
        failed++;
        this.logger.error(`Failed to analyze chat ${chat.chatId}: ${error.message}`);
      }

      if (processed + failed < chats.length) {
        await this.delay(BATCH_DELAY_MS);
      }
    }

    this.logger.log(
      `Behavioral analysis complete for account ${accountId}: ${processed} succeeded, ${failed} failed`,
    );
  }

  private async analyzeChat(
    accountId: string,
    chatId: string,
    config: { behavioralAlertMinMessages: number; maxHistoryMessages: number },
    trigger: {
      triggeredBy: string;
      triggeringMessageId: string | null;
      triggeringConfidence: number | null;
    },
  ): Promise<void> {
    try {
      const maxMessages = Math.min(
        config.maxHistoryMessages || 300,
        MAX_HISTORY_MESSAGES_FOR_ANALYSIS,
      );
      const messages = await this.getRecentMessages(accountId, chatId, maxMessages);

      if (messages.length < config.behavioralAlertMinMessages) {
        this.logger.debug(
          `Chat ${chatId} has ${messages.length} messages (min: ${config.behavioralAlertMinMessages}), skipping`,
        );
        return;
      }

      const language = this.detectLanguage(messages);

      this.logger.log(
        `Analyzing ${messages.length} messages for behavioral patterns in chat ${chatId} (language: ${language})`,
      );

      const analysis = await this.llmService.analyzeBehavioralPatterns(messages, language, accountId);

      if (analysis.safeConversation || analysis.patterns.length === 0) {
        this.logger.debug(`Chat ${chatId} appears safe, no behavioral alerts`);
        await this.clearResolvedAlerts(accountId, chatId);
        return;
      }

      await this.saveAlerts(accountId, chatId, messages, analysis, trigger);
    } catch (error: any) {
      if (isBudgetExceededError(error)) {
        // No retry — budget is gone. PWA banner already lit via BudgetState.
        this.logger.warn(
          `Behavioral analysis skipped for chat ${chatId}: budget_exceeded`,
        );
        return;
      }

      this.logger.error(
        `Behavioral analysis failed for chat ${chatId}: ${error.message}`,
        error.stack,
      );

      if (error.status === 429 || error.message?.includes('429')) {
        throw new Error('Rate limited - will retry');
      }
      if (error.status === 401 || error.message?.includes('401')) {
        throw new Error('Authentication failed - will retry');
      }
      throw error;
    }
  }

  private async saveAlerts(
    accountId: string,
    chatId: string,
    messages: any[],
    analysis: BehavioralAnalysisResult,
    trigger: {
      triggeredBy: string;
      triggeringMessageId: string | null;
      triggeringConfidence: number | null;
    },
  ): Promise<void> {
    const contactMessage = messages.find((m) => !m.fromMe);
    const contactJid = contactMessage?.senderId || 'unknown';
    const contactName = contactMessage?.senderName || null;

    const timestamps = messages.map((m) => new Date(m.timestamp));
    const timeframeStart = new Date(Math.min(...timestamps.map((t) => t.getTime())));
    const timeframeEnd = new Date(Math.max(...timestamps.map((t) => t.getTime())));

    for (const pattern of analysis.patterns) {
      if (!isValidBehavioralPattern(pattern.pattern)) {
        this.logger.warn(`Skipping invalid pattern: ${pattern.pattern}`);
        continue;
      }

      // Require LLM-supplied evidence; reject patterns with no evidence at all.
      if (!pattern.evidence || pattern.evidence.length === 0) {
        this.logger.warn(
          `Skipping pattern ${pattern.pattern} for chat ${chatId}: LLM returned no evidence quotes. ` +
          `Behavioral alerts must be backed by verifiable cited evidence; not falling back to keyword extraction.`,
        );
        continue;
      }

      // Match LLM evidence quotes against actual messages with a strict threshold.
      // Items that fail to match are dropped (sender/timestamp would be null otherwise).
      const enrichedEvidence = this.matchEvidenceToMessages(pattern.evidence, messages)
        .filter((item) => item.sender !== null && item.timestamp !== null);

      if (enrichedEvidence.length === 0) {
        this.logger.warn(
          `Skipping pattern ${pattern.pattern} for chat ${chatId}: none of the ${pattern.evidence.length} ` +
          `LLM evidence quotes matched real messages above the strict threshold. Likely hallucinated quotes.`,
        );
        continue;
      }

      await this.prisma.behavioralAlert.upsert({
        where: {
          accountId_chatId_pattern: {
            accountId,
            chatId,
            pattern: pattern.pattern,
          },
        },
        create: {
          accountId,
          chatId,
          contactJid,
          contactName,
          pattern: pattern.pattern,
          severity: pattern.severity,
          summary: pattern.summary,
          evidence: JSON.stringify(enrichedEvidence),
          overallRisk: analysis.overallRisk,
          timeframeStart,
          timeframeEnd,
          status: 'active',
          promptVersion: PROMPT_VERSIONS.behavioral,
          triggeredBy: trigger.triggeredBy,
          triggeringMessageId: trigger.triggeringMessageId,
          triggeringConfidence: trigger.triggeringConfidence,
        },
        // NOTE: digest-state timestamps (digestClaimedAt/digestSentAt) are intentionally
        // absent from this update branch. The state machine is owned exclusively by
        // BehavioralReportService — re-analysis of the same (account, chat, pattern)
        // row never re-arms the digest (send-once policy). See spec at
        // docs/superpowers/specs/2026-05-17-behavioural-digest-dedup-design.md
        update: {
          severity: pattern.severity,
          summary: pattern.summary,
          evidence: JSON.stringify(enrichedEvidence),
          overallRisk: analysis.overallRisk,
          timeframeStart,
          timeframeEnd,
          contactName,
          promptVersion: PROMPT_VERSIONS.behavioral,
          // Update trigger provenance — an event-triggered run that finds a
          // pattern on top of a previously-scheduled alert should reflect
          // the more-urgent provenance.
          triggeredBy: trigger.triggeredBy,
          triggeringMessageId: trigger.triggeringMessageId,
          triggeringConfidence: trigger.triggeringConfidence,
        },
      });

      this.logger.log(
        `Behavioral alert saved: ${pattern.pattern} (severity ${pattern.severity}) for chat ${chatId} with ${enrichedEvidence.length} evidence items`,
      );
    }
  }

  /**
   * Match LLM-generated evidence quotes to actual messages from the conversation.
   * Returns enriched evidence items with sender, timestamp, and verified text.
   */
  private matchEvidenceToMessages(
    evidenceQuotes: string[],
    messages: Array<{ id: string; content: string; senderId: string; senderName: string; timestamp: Date; fromMe: boolean }>,
  ): EvidenceItem[] {
    // Strict threshold (0.7 word-overlap or exact substring). A quote that shares
    // <70% of its words with any real message is treated as hallucinated and dropped.
    const MATCH_THRESHOLD = 0.7;

    return evidenceQuotes.slice(0, 5).map((quote) => {
      const normalizedQuote = quote.toLowerCase().trim().replace(/\s+/g, ' ');
      const quoteWords = normalizedQuote.split(/\s+/);

      if (quoteWords.length === 0) {
        return { text: quote, sender: null, timestamp: null, isFromContact: null, matchedQuote: quote };
      }

      let bestMatch: typeof messages[0] | null = null;
      let bestScore = 0;

      for (const msg of messages) {
        if (!msg.content) continue;
        const normalizedContent = msg.content.toLowerCase().trim().replace(/\s+/g, ' ');

        // Exact substring match — highest confidence
        if (normalizedContent.includes(normalizedQuote)) {
          bestMatch = msg;
          bestScore = 1.0;
          break;
        }

        // Word overlap score
        const contentWords = new Set(normalizedContent.split(/\s+/));
        const overlapCount = quoteWords.filter((w) => contentWords.has(w)).length;
        const score = overlapCount / quoteWords.length;

        if (score > bestScore) {
          bestScore = score;
          bestMatch = msg;
        }
      }

      if (bestMatch && bestScore >= MATCH_THRESHOLD) {
        return {
          text: bestMatch.content,
          sender: bestMatch.senderName || bestMatch.senderId,
          timestamp: new Date(bestMatch.timestamp).toISOString(),
          isFromContact: !bestMatch.fromMe,
          matchedQuote: quote,
        };
      }

      // No good match — keep the LLM quote with null metadata
      return { text: quote, sender: null, timestamp: null, isFromContact: null, matchedQuote: quote };
    });
  }

  private async clearResolvedAlerts(accountId: string, chatId: string): Promise<void> {
    const activeAlerts = await this.prisma.behavioralAlert.findMany({
      where: { accountId, chatId, status: 'active' },
    });

    if (activeAlerts.length > 0) {
      this.logger.log(
        `Chat ${chatId} now appears safe, ${activeAlerts.length} active alerts will remain for review`,
      );
    }
  }

  private async getChatsWithSufficientMessages(
    accountId: string,
    minMessages: number,
  ): Promise<{ chatId: string; _count: number }[]> {
    const chats = await this.prisma.message.groupBy({
      by: ['chatId'],
      where: { accountId },
      _count: { id: true },
      having: {
        id: { _count: { gte: minMessages } },
      },
    });

    return chats.map((c) => ({ chatId: c.chatId, _count: c._count.id }));
  }

  private async getRecentMessages(
    accountId: string,
    chatId: string,
    maxMessages: number,
  ): Promise<any[]> {
    return this.prisma.message.findMany({
      where: { accountId, chatId },
      orderBy: { timestamp: 'asc' },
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

  private detectLanguage(messages: any[]): string {
    const hebrewPattern = /[\u0590-\u05FF]/;
    let hebrewCount = 0;
    let totalWithContent = 0;

    for (const msg of messages.slice(0, 50)) {
      if (msg.content) {
        totalWithContent++;
        if (hebrewPattern.test(msg.content)) {
          hebrewCount++;
        }
      }
    }

    if (totalWithContent > 0 && hebrewCount / totalWithContent > 0.3) {
      return 'Hebrew';
    }
    return 'English';
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
