import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SqliteQueueService } from './sqlite-queue.service';

export interface TextQueueOptions {
  /** Chat the message belongs to — enables burst batching on the worker. */
  chatId?: string;
  accountId?: string;
  /**
   * Bulk-import / recovery re-queues pass true to skip the batching window
   * (processAfter = now). Live ingestion leaves it unset and gets the delay.
   */
  immediate?: boolean;
}

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);

  // Queue names
  private readonly TEXT_QUEUE = 'text-analysis';
  private readonly AUDIO_QUEUE = 'audio-analysis';
  private readonly IMAGE_QUEUE = 'image-analysis';
  private readonly VIDEO_QUEUE = 'video-analysis';
  private readonly CHAT_INSIGHTS_QUEUE = 'chat-insights';
  private readonly BEHAVIORAL_ANALYSIS_QUEUE = 'behavioral-analysis';

  constructor(
    private sqliteQueue: SqliteQueueService,
    private configService: ConfigService,
  ) {}

  async onModuleInit() {
    this.logger.log('SQLite queue service started');
  }

  async onModuleDestroy() {
    this.logger.log('SQLite queue service stopped');
  }

  /**
   * Debounce window (seconds) applied to live text-analysis jobs so bursts
   * from the same chat accumulate and the worker can screen them in one LLM
   * call. Mirrors the worker's TEXT_BATCH_* settings; both apps read their
   * own env.
   */
  private getTextBatchDelaySeconds(): number {
    const enabled = this.configService.get<string>('TEXT_BATCH_ENABLED');
    if (enabled === 'false' || enabled === '0') {
      return 0;
    }
    const raw = Number(this.configService.get<string>('TEXT_BATCH_WINDOW_SECONDS'));
    return Number.isFinite(raw) && raw > 0 ? raw : 30;
  }

  async sendToTextQueue(messageId: string, options?: TextQueueOptions): Promise<boolean> {
    try {
      if (this.sqliteQueue.hasMessageInQueue(this.TEXT_QUEUE, messageId)) {
        this.logger.debug(`Message ${messageId} already in text queue, skipping`);
        return true;
      }
      const delaySeconds = options?.immediate ? 0 : this.getTextBatchDelaySeconds();
      const jobId = await this.sqliteQueue.send(
        this.TEXT_QUEUE,
        {
          messageId,
          type: 'text',
          chatId: options?.chatId,
          accountId: options?.accountId,
          timestamp: new Date().toISOString(),
        },
        delaySeconds > 0 ? { delaySeconds } : undefined,
      );
      this.logger.log(`Message ${messageId} sent to text queue. JobId: ${jobId}`);
      return true;
    } catch (error: any) {
      this.logger.error(`Failed to send message ${messageId} to text queue: ${error.message}`, error.stack);
      return false;
    }
  }

  async sendToAudioQueue(messageId: string): Promise<boolean> {
    try {
      if (this.sqliteQueue.hasMessageInQueue(this.AUDIO_QUEUE, messageId)) {
        this.logger.debug(`Message ${messageId} already in audio queue, skipping`);
        return true;
      }
      const jobId = await this.sqliteQueue.send(
        this.AUDIO_QUEUE,
        {
          messageId,
          type: 'audio',
          timestamp: new Date().toISOString(),
        },
        {
          retryLimit: 3,
          retryDelay: 60, // 1 minute between retries
          expireInSeconds: 60 * 60, // Expire after 1 hour
        },
      );
      this.logger.log(`Message ${messageId} sent to audio queue. JobId: ${jobId}`);
      return true;
    } catch (error: any) {
      this.logger.error(`Failed to send message ${messageId} to audio queue: ${error.message}`, error.stack);
      return false;
    }
  }

  async sendToImageQueue(messageId: string, language?: string): Promise<boolean> {
    try {
      if (this.sqliteQueue.hasMessageInQueue(this.IMAGE_QUEUE, messageId)) {
        this.logger.debug(`Message ${messageId} already in image queue, skipping`);
        return true;
      }
      const jobId = await this.sqliteQueue.send(
        this.IMAGE_QUEUE,
        {
          messageId,
          type: 'image',
          language,
          timestamp: new Date().toISOString(),
        },
        {
          retryLimit: 3,
          retryDelay: 60,
          expireInSeconds: 60 * 60,
        },
      );
      this.logger.log(`Message ${messageId} sent to image queue. JobId: ${jobId}`);
      return true;
    } catch (error: any) {
      this.logger.error(`Failed to send message ${messageId} to image queue: ${error.message}`, error.stack);
      return false;
    }
  }

  async sendToVideoQueue(messageId: string, language?: string): Promise<boolean> {
    try {
      if (this.sqliteQueue.hasMessageInQueue(this.VIDEO_QUEUE, messageId)) {
        this.logger.debug(`Message ${messageId} already in video queue, skipping`);
        return true;
      }
      const jobId = await this.sqliteQueue.send(
        this.VIDEO_QUEUE,
        {
          messageId,
          type: 'video',
          language,
          timestamp: new Date().toISOString(),
        },
        {
          retryLimit: 2, // Fewer retries since video processing is expensive
          retryDelay: 120, // 2 minutes between retries
          expireInSeconds: 60 * 60 * 2, // 2-hour expiry since processing is slower
        },
      );
      this.logger.log(`Message ${messageId} sent to video queue. JobId: ${jobId}`);
      return true;
    } catch (error: any) {
      this.logger.error(`Failed to send message ${messageId} to video queue: ${error.message}`, error.stack);
      return false;
    }
  }

  async sendToBehavioralAnalysisQueue(accountId: string): Promise<string> {
    try {
      const jobId = await this.sqliteQueue.send(this.BEHAVIORAL_ANALYSIS_QUEUE, { accountId });
      this.logger.log(`Behavioral analysis job ${jobId} queued for account ${accountId}`);
      return jobId;
    } catch (error: any) {
      this.logger.error(`Failed to send behavioral analysis job to queue: ${error.message}`, error.stack);
      throw error;
    }
  }

  async sendToChatInsightsQueue(
    accountId: string,
    chatId?: string,
    uiLanguage: 'en' | 'he' | 'ru' = 'en',
  ): Promise<string> {
    try {
      const jobId = await this.sqliteQueue.send(this.CHAT_INSIGHTS_QUEUE, {
        accountId,
        chatId,
        uiLanguage,
      });
      this.logger.log(`Chat insights job ${jobId} queued for account ${accountId}${chatId ? `, chat ${chatId}` : ''}`);
      return jobId;
    } catch (error: any) {
      this.logger.error(`Failed to send chat insights job to queue: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Remove expired jobs from the queue database.
   * @returns Number of deleted rows
   */
  clearExpiredJobs(): number {
    return this.sqliteQueue.clearExpiredJobs();
  }
}
