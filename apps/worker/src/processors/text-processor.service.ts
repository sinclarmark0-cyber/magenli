import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessageService } from '../services/message.service';
import { LLMService, AnalysisResult, RUDE_CONTEXT_MIN_MESSAGES } from '../services/llm.service';
import { MessageDeletionService } from '../services/message-deletion.service';
import { DetectionFilterService } from '../services/detection-filter.service';
import { SqliteQueueService, QueueJob } from '../database/sqlite-queue.service';
import { BehavioralTriggerService } from '../services/behavioral-trigger.service';
import { isBudgetExceededError } from '../services/budget-guard.service';
import { HarmCategory } from '../shared/prisma-types';
import { BaseProcessorService, QueueMessage, BatchProcessingOptions } from './base-processor.service';

@Injectable()
export class TextProcessorService extends BaseProcessorService {
  private readonly textBatchEnabled: boolean;
  private readonly textBatchMaxMessages: number;

  constructor(
    configService: ConfigService,
    sqliteQueue: SqliteQueueService,
    private messageService: MessageService,
    private llmService: LLMService,
    private messageDeletionService: MessageDeletionService,
    private detectionFilterService: DetectionFilterService,
    private behavioralTrigger: BehavioralTriggerService,
  ) {
    super(configService, sqliteQueue, TextProcessorService.name);
    this.textBatchEnabled = (configService.get<string>('TEXT_BATCH_ENABLED') ?? 'true') !== 'false';
    const maxRaw = Number(configService.get<string>('TEXT_BATCH_MAX_MESSAGES'));
    this.textBatchMaxMessages = Number.isFinite(maxRaw) && maxRaw > 1 ? Math.floor(maxRaw) : 10;
  }

  protected getQueueName(): string {
    return 'text-analysis';
  }

  protected getProcessorName(): string {
    return 'Text message processor';
  }

  protected getBatchOptions(): BatchProcessingOptions {
    return {
      batchSize: 5,
      pollingIntervalSeconds: 2,
    };
  }

  /**
   * Burst batching: claim the first due job, then atomically claim its due
   * same-chat siblings (up to TEXT_BATCH_MAX_MESSAGES) so the whole burst is
   * screened in one LLM call. Kill switch TEXT_BATCH_ENABLED=false restores
   * the old per-message fetch.
   */
  protected override fetchJobs(queueName: string, batchSize: number): QueueJob[] {
    if (!this.textBatchEnabled) {
      return super.fetchJobs(queueName, batchSize);
    }

    const first = this.sqliteQueue.fetchBatch(queueName, 1);
    if (first.length === 0) {
      return first;
    }

    const firstData = first[0].data as QueueMessage;
    const chatId = firstData?.chatId;
    const accountId = firstData?.accountId;
    if (!chatId || !accountId) {
      // Legacy job without chatId/accountId in its payload — process alone
      return first;
    }

    const siblings = this.sqliteQueue.fetchChatBatch(
      queueName,
      chatId,
      accountId,
      this.textBatchMaxMessages - 1,
    );
    return [...first, ...siblings];
  }

  /**
   * Batch mode processes each claimed same-chat group with one LLM call;
   * singletons and legacy jobs (no chatId/accountId) go through the
   * per-message path. Groups are keyed by accountId+chatId — chat JIDs are
   * not unique across accounts and the batch call bills one account's key.
   */
  protected override async processBatchWithErrorIsolation(jobs: QueueJob[]): Promise<void> {
    if (!this.textBatchEnabled) {
      return super.processBatchWithErrorIsolation(jobs);
    }

    const groups = new Map<string, QueueJob[]>();
    const singles: QueueJob[] = [];
    for (const job of jobs) {
      const data = job.data as QueueMessage;
      const key = data?.chatId && data?.accountId ? `${data.accountId}|${data.chatId}` : null;
      if (key) {
        const group = groups.get(key) ?? [];
        group.push(job);
        groups.set(key, group);
      } else {
        singles.push(job);
      }
    }

    for (const group of [...singles.map((j) => [j]), ...groups.values()]) {
      if (group.length === 1) {
        await super.processBatchWithErrorIsolation(group);
        continue;
      }
      try {
        await this.processChatGroup(group);
      } catch (error: any) {
        // Whole-call failure — re-queue every job in the group with the
        // standard retry/backoff so the burst is attempted again.
        this.logger.error(
          `Batch text analysis failed for ${group.length} jobs: ${error.message}`,
          error.stack,
        );
        for (const job of group) {
          await this.sqliteQueue.retry(job, 60);
        }
      }
    }
  }

  /**
   * Screen a same-chat burst with a single batched LLM call, then run the
   * standard per-message fan-out for each verdict. Messages the batch response
   * did not cover fall back to single-message analyzeText.
   */
  private async processChatGroup(jobs: QueueJob[]): Promise<void> {
    const chatId = (jobs[0].data as QueueMessage).chatId;
    this.logger.log(`🧺 Processing TEXT batch: ${jobs.length} messages (chat ${chatId})`);

    // Load each message with its own context window
    const entries: Array<{ job: QueueJob; message: any; contextMessages: any[] }> = [];
    for (const job of jobs) {
      const messageId = (job.data as QueueMessage).messageId;
      try {
        const messageData = await this.messageService.getMessageWithContext(messageId);
        if (!messageData) {
          this.logger.warn(`Message ${messageId} not found in database`);
          continue; // Job completes successfully (message doesn't exist)
        }

        const { message, contextMessages } = messageData;

        if (message.isAnalyzed) {
          this.logger.debug(`Message ${messageId} already analyzed`);
          continue;
        }

        if (!message.content) {
          this.logger.warn(`Message ${messageId} has no content to analyze`);
          await this.messageService.markAsAnalyzed(messageId);
          continue;
        }

        entries.push({ job, message, contextMessages });
      } catch (error: any) {
        this.logger.error(`Failed to load message ${messageId}: ${error.message}`, error.stack);
        await this.sqliteQueue.retry(job, 60);
      }
    }

    if (entries.length === 0) {
      return;
    }

    if (entries.length === 1) {
      // Only one analyzable message left — the per-message path is cheaper
      try {
        await this.processSingleMessage(entries[0].job.data as QueueMessage);
      } catch (error: any) {
        this.logger.error(
          `Failed to process job ${entries[0].job.id} (messageId: ${entries[0].message.id}): ${error.message}`,
          error.stack,
        );
        await this.sqliteQueue.retry(entries[0].job, 60);
      }
      return;
    }

    // The batch shares the OLDEST message's context block: later batch members
    // appear in the NEW MESSAGES list itself, so this keeps the prompt prefix
    // stable without duplicating them in the context.
    const sharedContext = entries[0].contextMessages;
    const accountId = entries[0].message.accountId;

    let verdicts: (AnalysisResult | null)[];
    try {
      verdicts = await this.llmService.analyzeTextBatch(
        entries.map((e) => ({ id: e.message.id, content: e.message.content })),
        sharedContext,
        accountId,
      );
    } catch (error: any) {
      // OpenRouter budget-exceeded: the whole group can't be analyzed because the
      // virtual key has hit its cap. Mark every message failed and return —
      // don't retry (same as the single-message path).
      if (isBudgetExceededError(error)) {
        for (const entry of entries) {
          this.logger.warn(`Message ${entry.message.id} failed: budget_exceeded`);
          await this.messageService.markAsFailed(entry.message.id, 'budget_exceeded');
        }
        return;
      }
      throw error;
    }

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      try {
        let analysis = verdicts[i] ?? null;

        if (!analysis) {
          this.logger.warn(
            `Batch verdict missing for message ${entry.message.id} — falling back to single-message analysis`,
          );
          analysis = await this.llmService.analyzeText(
            entry.message.content,
            entry.contextMessages,
            entry.message.accountId,
          );
        } else {
          // RUDE_DISRESPECTFUL post-hoc guard, per message with that message's
          // own context size — identical to the single-message path (which
          // applies it inside analyzeText on the fallback above).
          if (
            analysis.category === HarmCategory.RUDE_DISRESPECTFUL &&
            entry.contextMessages.length < RUDE_CONTEXT_MIN_MESSAGES
          ) {
            this.logger.warn(
              `Discarding RUDE_DISRESPECTFUL detection: only ${entry.contextMessages.length} context messages (need ${RUDE_CONTEXT_MIN_MESSAGES})`,
            );
            analysis = {
              category: null,
              confidence: 0,
              reasoning: `RUDE_DISRESPECTFUL requires at least ${RUDE_CONTEXT_MIN_MESSAGES} prior messages of conversation context (had ${entry.contextMessages.length}); detection discarded.`,
            };
          }
        }

        await this.applyAnalysis(entry.message, entry.contextMessages, analysis);
        this.logger.log(`✅ Completed TEXT message analysis: ${entry.message.id} (batch)`);
      } catch (error: any) {
        if (isBudgetExceededError(error)) {
          this.logger.warn(`Message ${entry.message.id} failed: budget_exceeded`);
          await this.messageService.markAsFailed(entry.message.id, 'budget_exceeded');
          continue;
        }
        this.logger.error(
          `Failed to process job ${entry.job.id} (messageId: ${entry.message.id}): ${error.message}`,
          error.stack,
        );
        await this.sqliteQueue.retry(entry.job, 60);
      }
    }
  }

  /**
   * Per-message downstream fan-out shared by the single and batch paths:
   * detection filtering, Tier-1 behavioral trigger, mark-analyzed, and
   * privacy-mode deletion.
   */
  private async applyAnalysis(
    message: any,
    contextMessages: any[],
    analysis: AnalysisResult,
  ): Promise<void> {
    // Process analysis and create detection if filters pass
    const { detectionCreated } = await this.detectionFilterService.processAnalysis(
      analysis,
      { id: message.id, userId: message.userId, accountId: message.accountId },
      contextMessages,
      'text',
    );

    // Tier-1 event trigger: high-risk classifications (sexual content, threats,
    // self-harm, hate speech, high-confidence harassment) fire an immediate
    // behavioral re-analysis instead of waiting for the weekly schedule.
    // Dedup is per-chat with a 6h cooldown — see BehavioralTriggerService.
    const triggerReason = this.behavioralTrigger.shouldTrigger(analysis);
    if (triggerReason && message.chatId) {
      try {
        await this.behavioralTrigger.enqueueIfNew({
          accountId: message.accountId,
          chatId: message.chatId,
          triggeredBy: triggerReason,
          triggeringMessageId: message.id,
          triggeringConfidence: (analysis as any)?.confidence,
        });
      } catch (err: any) {
        // Trigger enqueue failure should not break message processing —
        // weekly schedule still covers the chat.
        this.logger.warn(
          `Tier-1 behavioral trigger enqueue failed for chat ${message.chatId}: ${err.message}`,
        );
      }
    }

    // Mark as analyzed
    await this.messageService.markAsAnalyzed(message.id);

    // Delete if non-harmful and privacy mode is enabled
    await this.messageDeletionService.deleteIfNonHarmful(message.id, detectionCreated);
  }

  protected async processSingleMessage(data: QueueMessage): Promise<void> {
    const { messageId } = data;

    try {
      // Get message from database
      const messageData = await this.messageService.getMessageWithContext(messageId);
      if (!messageData) {
        this.logger.warn(`Message ${messageId} not found in database`);
        return; // Job completes successfully (message doesn't exist)
      }

      const { message, contextMessages } = messageData;

      this.logger.log(`🔍 Processing TEXT message: ${messageId}`);

      // Skip if already analyzed
      if (message.isAnalyzed) {
        this.logger.debug(`Message ${messageId} already analyzed`);
        return;
      }

      // Skip if no content
      if (!message.content) {
        this.logger.warn(`Message ${messageId} has no content to analyze`);
        await this.messageService.markAsAnalyzed(messageId);
        return;
      }

      // Analyze with OpenAI
      const analysis = await this.llmService.analyzeText(message.content, contextMessages, message.accountId);

      await this.applyAnalysis(message, contextMessages, analysis);

      this.logger.log(`✅ Completed TEXT message analysis: ${messageId}`);
    } catch (error: any) {
      // OpenRouter budget-exceeded: this single message can't be analyzed because
      // the virtual key has hit its cap. Mark it failed and return — don't
      // retry. The next message attempts normally; if budget refilled it
      // succeeds and the PWA's banner clears.
      if (isBudgetExceededError(error)) {
        this.logger.warn(`Message ${messageId} failed: budget_exceeded`);
        await this.messageService.markAsFailed(messageId, 'budget_exceeded');
        return;
      }

      this.logger.error(`Failed to process message ${messageId}: ${error.message}`, error.stack);

      // Handle Authentication Errors (401) - API key issues
      if (
        error.status === 401 ||
        (error.message &&
          (error.message.includes('401') ||
            error.message.includes('authentication') ||
            error.message.includes('User not found')))
      ) {
        this.logger.error(
          `OpenRouter API authentication failed (401). Processing stopped until API key is fixed.`,
        );
        this.logger.error(
          `Please verify your OPENROUTER_API_KEY is valid and has access to the configured text model (OPENROUTER_TEXT_MODEL_PRIMARY).`,
        );
        this.logger.error(`Check your API key at: https://openrouter.ai/keys`);

        // Throw error to trigger retry with backoff
        throw new Error('Authentication failed - will retry');
      }

      // Handle Rate Limits and Quota Exceeded (429) — non-budget rate limits
      // come through here (model RPM caps). Budget-exceeded was handled above.
      if (error.status === 429 || (error.message && error.message.includes('429'))) {
        if (error.message && error.message.toLowerCase().includes('quota')) {
          this.logger.error('OpenAI Quota Exceeded. Job will be retried.');
          throw new Error('Quota exceeded - will retry');
        } else {
          this.logger.warn('OpenAI Rate Limit. Job will be retried.');
          throw new Error('Rate limited - will retry');
        }
      }

      // Handle Bad Request (400) - could be invalid request format, token limits, etc.
      if (error.status === 400 || (error.message && error.message.includes('400'))) {
        this.logger.error(
          `Bad Request (400) from OpenAI API. This might indicate: invalid request format, token limit exceeded, or API configuration issue.`,
        );
        this.logger.error(`Error details: ${error.message}`);

        // Throw error to trigger retry
        throw new Error('Bad request - will retry');
      }

      // For other errors, throw to trigger retry
      throw error;
    }
  }
}
