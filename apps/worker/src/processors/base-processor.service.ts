import { Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SqliteQueueService, QueueJob } from '../database/sqlite-queue.service';

export interface QueueMessage {
  messageId: string;
  type: string;
  timestamp: string;
  language?: string;
  /** Chat the message belongs to — present on text-analysis jobs; enables burst batching. */
  chatId?: string;
  accountId?: string;
}

export interface BatchProcessingOptions {
  batchSize: number;
  pollingIntervalSeconds: number;
  /** Maximum polling interval when queue is empty (default: 30s) */
  maxBackoffSeconds?: number;
  /** Maximum concurrent job processing within a batch (default: unlimited) */
  maxConcurrency?: number;
}

/**
 * Base class for message processors that use SQLite queues.
 * Handles common patterns: polling loop, batch error isolation, retry logic,
 * and exponential backoff when queue is empty.
 *
 * Subclasses must implement:
 * - getQueueName(): string - Return the queue name for this processor
 * - getProcessorName(): string - Return a human-readable name for logging
 * - processSingleMessage(data: QueueMessage): Promise<void> - Process one message
 * - getBatchOptions(): BatchProcessingOptions - Return batch configuration
 */
export abstract class BaseProcessorService implements OnModuleInit, OnModuleDestroy {
  protected readonly logger: Logger;
  private pollingTimeout: NodeJS.Timeout | null = null;
  private currentBackoffMs: number = 0;
  private isShuttingDown = false;

  constructor(
    protected configService: ConfigService,
    protected sqliteQueue: SqliteQueueService,
    loggerContext: string,
  ) {
    this.logger = new Logger(loggerContext);
  }

  async onModuleInit() {
    const { pollingIntervalSeconds } = this.getBatchOptions();
    this.currentBackoffMs = pollingIntervalSeconds * 1000;
    this.scheduleNextPoll();

    const { batchSize, maxBackoffSeconds } = this.getBatchOptions();
    this.logger.log(
      `${this.getProcessorName()} started (base: ${pollingIntervalSeconds}s, max backoff: ${maxBackoffSeconds || 30}s, batch: ${batchSize})`,
    );
  }

  async onModuleDestroy() {
    this.isShuttingDown = true;
    if (this.pollingTimeout) {
      clearTimeout(this.pollingTimeout);
      this.pollingTimeout = null;
    }
    this.logger.debug(`${this.getProcessorName()} stopped`);
  }

  /**
   * Schedule the next polling iteration with current backoff
   */
  private scheduleNextPoll(): void {
    if (this.isShuttingDown) return;

    this.pollingTimeout = setTimeout(async () => {
      await this.pollOnce();
      this.scheduleNextPoll();
    }, this.currentBackoffMs);
  }

  /**
   * Execute a single polling iteration
   */
  private async pollOnce(): Promise<void> {
    const queueName = this.getQueueName();
    const { batchSize, pollingIntervalSeconds, maxBackoffSeconds = 30 } = this.getBatchOptions();
    const baseIntervalMs = pollingIntervalSeconds * 1000;
    const maxBackoffMs = maxBackoffSeconds * 1000;

    try {
      const jobs = this.fetchJobs(queueName, batchSize);

      if (jobs.length === 0) {
        // Exponential backoff on empty queue (double, but cap at max)
        const previousBackoff = this.currentBackoffMs;
        this.currentBackoffMs = Math.min(this.currentBackoffMs * 2, maxBackoffMs);

        if (this.currentBackoffMs !== previousBackoff) {
          this.logger.debug(
            `Queue "${queueName}" empty, increasing backoff to ${this.currentBackoffMs / 1000}s`,
          );
        }
        return;
      }

      // Reset to base interval when jobs are found
      if (this.currentBackoffMs !== baseIntervalMs) {
        this.logger.debug(
          `Found ${jobs.length} jobs in "${queueName}", resetting backoff to ${pollingIntervalSeconds}s`,
        );
        this.currentBackoffMs = baseIntervalMs;
      }

      this.logger.debug(`Fetched ${jobs.length} jobs from queue "${queueName}"`);
      await this.processBatchWithErrorIsolation(jobs);
    } catch (error: any) {
      this.logger.error(
        `Polling error for queue "${queueName}": ${error.message}`,
        error.stack,
      );
    }
  }

  /**
   * Fetch due jobs for one polling iteration. Subclasses can override to
   * change the claiming strategy (e.g. claim a whole same-chat burst).
   */
  protected fetchJobs(queueName: string, batchSize: number): QueueJob[] {
    return this.sqliteQueue.fetchBatch(queueName, batchSize);
  }

  /**
   * Process a batch of jobs with error isolation and optional concurrency limiting.
   * Each job is processed independently - failures don't poison the entire batch.
   */
  protected async processBatchWithErrorIsolation(jobs: QueueJob[]): Promise<void> {
    const { maxConcurrency } = this.getBatchOptions();

    // Process job with error handling
    const processJob = async (job: any): Promise<void> => {
      try {
        await this.processSingleMessage(job.data as QueueMessage);
      } catch (error: any) {
        this.logger.error(
          `Failed to process job ${job.id} (messageId: ${job.data.messageId}): ${error.message}`,
          error.stack,
        );

        // Retry job with exponential backoff
        await this.sqliteQueue.retry(job, 60);
        throw error;
      }
    };

    let results: PromiseSettledResult<void>[];

    if (maxConcurrency && maxConcurrency > 0 && maxConcurrency < jobs.length) {
      // Concurrency-limited processing
      results = await this.runWithConcurrencyLimit(jobs, processJob, maxConcurrency);
    } else {
      // Unlimited concurrency (original behavior)
      results = await Promise.allSettled(jobs.map(processJob));
    }

    // Log batch processing summary
    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed > 0) {
      this.logger.warn(
        `${this.getProcessorName()} batch processed: ${succeeded} succeeded, ${failed} failed (will retry)`,
      );
    }
  }

  /**
   * Run async tasks with concurrency limit (simple semaphore pattern)
   */
  private async runWithConcurrencyLimit<T, R>(
    items: T[],
    fn: (item: T) => Promise<R>,
    limit: number,
  ): Promise<PromiseSettledResult<R>[]> {
    const results: PromiseSettledResult<R>[] = new Array(items.length);
    let currentIndex = 0;

    const runNext = async (): Promise<void> => {
      while (currentIndex < items.length) {
        const index = currentIndex++;
        try {
          const result = await fn(items[index]);
          results[index] = { status: 'fulfilled', value: result };
        } catch (error) {
          results[index] = { status: 'rejected', reason: error };
        }
      }
    };

    // Start 'limit' number of concurrent workers
    const workers = Array.from({ length: Math.min(limit, items.length) }, () => runNext());
    await Promise.all(workers);

    return results;
  }

  /**
   * Subclasses must implement these methods
   */
  protected abstract getQueueName(): string;
  protected abstract getProcessorName(): string;
  protected abstract processSingleMessage(data: QueueMessage): Promise<void>;
  protected abstract getBatchOptions(): BatchProcessingOptions;
}
