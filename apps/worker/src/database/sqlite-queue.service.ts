// This is a copy of the backend SqliteQueueService since worker needs the same queue interface
// Both backend and worker share the same queue database

import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Database from 'better-sqlite3';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface QueueJob {
  id: string;
  queue: string;
  data: any;
  attempts: number;
  maxAttempts: number;
  createdAt: Date;
  processAfter: Date;
  expiresAt: Date | null;
}

interface QueueOptions {
  retryLimit?: number;
  retryDelay?: number; // seconds
  expireInSeconds?: number;
  /** Delay before the job becomes processable (seconds). Default: immediate. */
  delaySeconds?: number;
}

@Injectable()
export class SqliteQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SqliteQueueService.name);
  private db: Database.Database;
  private isInitialized = false;

  constructor(private configService: ConfigService) {}

  onModuleInit() {
    const dbPath = this.configService.get<string>('QUEUE_DB_PATH') || './data/queue.db';

    this.logger.log(`Connecting to SQLite queue at: ${dbPath}`);

    // Ensure the directory exists
    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      this.logger.log(`Creating directory: ${dbDir}`);
      fs.mkdirSync(dbDir, { recursive: true });
    }

    this.db = new Database(dbPath);

    // Enable WAL mode for better concurrency
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('cache_size = 10000');
    this.db.pragma('temp_store = MEMORY');

    // Verify jobs table exists (backend should have created it)
    const tableExists = this.db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='jobs'`)
      .get();

    if (!tableExists) {
      this.logger.warn('Jobs table does not exist - creating it');
      this.createJobsTable();
    }

    // Index for fast duplicate detection by messageId inside JSON job data
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_jobs_queue_message_id
      ON jobs(queue, json_extract(data, '$.messageId'))
    `);

    // Index for chat-scoped batch claiming (text screen burst batching)
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_jobs_queue_chat_id
      ON jobs(queue, json_extract(data, '$.chatId'))
    `);

    this.isInitialized = true;
    this.logger.log('Worker connected to SQLite queue');
  }

  private createJobsTable() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        queue TEXT NOT NULL,
        data TEXT NOT NULL,
        attempts INTEGER DEFAULT 0,
        maxAttempts INTEGER DEFAULT 3,
        createdAt TEXT NOT NULL,
        processAfter TEXT NOT NULL,
        expiresAt TEXT
      )
    `);

    // Create index for efficient queue polling
    // Note: Cannot use datetime('now') in partial index (non-deterministic)
    // Expiration filtering happens at query time instead
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_queue_process
      ON jobs(queue, processAfter)
    `);
  }

  onModuleDestroy() {
    if (this.db) {
      this.db.close();
      this.logger.log('SQLite queue database closed');
    }
  }

  /**
   * Send a job to the queue
   * @param queue - Queue name
   * @param data - Job data (will be JSON stringified)
   * @param options - Retry and expiration options
   * @returns Job ID
   */
  async send(queue: string, data: any, options?: QueueOptions): Promise<string> {
    if (!this.isInitialized) {
      throw new Error('SqliteQueueService not initialized');
    }

    const id = crypto.randomUUID();
    const now = new Date();
    const processAfter = options?.delaySeconds
      ? new Date(now.getTime() + options.delaySeconds * 1000).toISOString()
      : now.toISOString();
    const expiresAt = options?.expireInSeconds
      ? new Date(now.getTime() + options.expireInSeconds * 1000).toISOString()
      : null;

    try {
      const stmt = this.db.prepare(`
        INSERT INTO jobs (id, queue, data, maxAttempts, createdAt, processAfter, expiresAt)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        id,
        queue,
        JSON.stringify(data),
        options?.retryLimit ?? 3,
        now.toISOString(),
        processAfter,
        expiresAt,
      );

      this.logger.debug(`Job ${id} added to queue "${queue}"`);
      return id;
    } catch (error: any) {
      this.logger.error(`Failed to send job to queue "${queue}": ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Fetch a batch of jobs from the queue
   * Jobs are fetched and deleted in a single transaction (atomic operation)
   */
  fetchBatch(queue: string, batchSize: number): QueueJob[] {
    if (!this.isInitialized) {
      throw new Error('SqliteQueueService not initialized');
    }

    try {
      const tx = this.db.transaction(() => {
        const now = new Date().toISOString();

        const jobs = this.db
          .prepare(
            `
          SELECT * FROM jobs
          WHERE queue = ?
            AND processAfter <= ?
            AND (expiresAt IS NULL OR expiresAt > ?)
          ORDER BY createdAt ASC
          LIMIT ?
        `,
          )
          .all(queue, now, now, batchSize) as any[];

        if (jobs.length === 0) return [];

        // Delete fetched jobs
        const ids = jobs.map((j) => j.id);
        const placeholders = ids.map(() => '?').join(',');
        this.db.prepare(`DELETE FROM jobs WHERE id IN (${placeholders})`).run(...ids);

        return jobs.map((j) => ({
          id: j.id,
          queue: j.queue,
          data: JSON.parse(j.data),
          attempts: j.attempts,
          maxAttempts: j.maxAttempts,
          createdAt: new Date(j.createdAt),
          processAfter: new Date(j.processAfter),
          expiresAt: j.expiresAt ? new Date(j.expiresAt) : null,
        }));
      });

      return tx();
    } catch (error: any) {
      this.logger.error(`Failed to fetch batch from queue "${queue}": ${error.message}`, error.stack);
      return [];
    }
  }

  /**
   * Claim all other due jobs in a queue that belong to the same chat OF THE
   * SAME ACCOUNT. Used by burst batching: after fetchBatch() claims the first
   * due job, this atomically claims its same-chat siblings (jobs are fetched
   * and deleted in a single transaction, same as fetchBatch). The accountId
   * match is mandatory — chat JIDs are not unique across accounts, and the
   * batch LLM call is billed to one account's virtual key.
   */
  fetchChatBatch(queue: string, chatId: string, accountId: string, limit: number): QueueJob[] {
    if (!this.isInitialized) {
      throw new Error('SqliteQueueService not initialized');
    }

    if (limit <= 0) {
      return [];
    }

    try {
      const tx = this.db.transaction(() => {
        const now = new Date().toISOString();

        const jobs = this.db
          .prepare(
            `
          SELECT * FROM jobs
          WHERE queue = ?
            AND processAfter <= ?
            AND (expiresAt IS NULL OR expiresAt > ?)
            AND json_extract(data, '$.chatId') = ?
            AND json_extract(data, '$.accountId') = ?
          ORDER BY createdAt ASC
          LIMIT ?
        `,
          )
          .all(queue, now, now, chatId, accountId, limit) as any[];

        if (jobs.length === 0) return [];

        const ids = jobs.map((j) => j.id);
        const placeholders = ids.map(() => '?').join(',');
        this.db.prepare(`DELETE FROM jobs WHERE id IN (${placeholders})`).run(...ids);

        return jobs.map((j) => ({
          id: j.id,
          queue: j.queue,
          data: JSON.parse(j.data),
          attempts: j.attempts,
          maxAttempts: j.maxAttempts,
          createdAt: new Date(j.createdAt),
          processAfter: new Date(j.processAfter),
          expiresAt: j.expiresAt ? new Date(j.expiresAt) : null,
        }));
      });

      return tx();
    } catch (error: any) {
      this.logger.error(`Failed to fetch chat batch from queue "${queue}": ${error.message}`, error.stack);
      return [];
    }
  }

  /**
   * Retry a failed job (re-insert with incremented attempts and delay)
   */
  async retry(job: QueueJob, retryDelaySeconds: number = 60): Promise<void> {
    const newAttempts = job.attempts + 1;

    if (newAttempts >= job.maxAttempts) {
      this.logger.warn(
        `Job ${job.id} exhausted retries (${job.maxAttempts} attempts) - not re-queuing`,
      );
      return;
    }

    // Exponential backoff
    const backoffMultiplier = Math.pow(2, newAttempts - 1);
    const delaySeconds = retryDelaySeconds * backoffMultiplier;
    const processAfter = new Date(Date.now() + delaySeconds * 1000).toISOString();

    try {
      const stmt = this.db.prepare(`
        INSERT INTO jobs (id, queue, data, attempts, maxAttempts, createdAt, processAfter, expiresAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        job.id,
        job.queue,
        JSON.stringify(job.data),
        newAttempts,
        job.maxAttempts,
        job.createdAt.toISOString(),
        processAfter,
        job.expiresAt?.toISOString() || null,
      );

      this.logger.debug(
        `Job ${job.id} re-queued for retry ${newAttempts}/${job.maxAttempts} (delay: ${delaySeconds}s)`,
      );
    } catch (error: any) {
      this.logger.error(`Failed to retry job ${job.id}: ${error.message}`, error.stack);
    }
  }

  /**
   * Get queue statistics
   */
  getQueueStats(queue: string): { total: number; ready: number; delayed: number } {
    if (!this.isInitialized) {
      return { total: 0, ready: 0, delayed: 0 };
    }

    try {
      const now = new Date().toISOString();
      const result = this.db
        .prepare(
          `
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN processAfter <= ? THEN 1 ELSE 0 END) as ready,
          SUM(CASE WHEN processAfter > ? THEN 1 ELSE 0 END) as delayed
        FROM jobs
        WHERE queue = ?
          AND (expiresAt IS NULL OR expiresAt > ?)
      `,
        )
        .get(now, now, queue, now) as any;

      return {
        total: result.total || 0,
        ready: result.ready || 0,
        delayed: result.delayed || 0,
      };
    } catch (error: any) {
      this.logger.error(`Failed to get stats for queue "${queue}": ${error.message}`);
      return { total: 0, ready: 0, delayed: 0 };
    }
  }

  /**
   * Check whether a messageId is already present in a queue.
   * Used to avoid duplicate re-queuing by the recovery scheduler.
   */
  hasMessageInQueue(queue: string, messageId: string): boolean {
    if (!this.isInitialized) {
      return false;
    }

    try {
      const row = this.db
        .prepare(
          `SELECT 1 FROM jobs WHERE queue = ? AND json_extract(data, '$.messageId') = ? LIMIT 1`,
        )
        .get(queue, messageId) as any;

      return !!row;
    } catch (error: any) {
      this.logger.error(
        `Failed to check queue membership for ${messageId} in ${queue}: ${error.message}`,
      );
      return false;
    }
  }

  /**
   * Clear all expired jobs (cleanup maintenance)
   * @returns Number of jobs deleted
   */
  clearExpiredJobs(): number {
    if (!this.isInitialized) {
      return 0;
    }

    try {
      const now = new Date().toISOString();
      const stmt = this.db.prepare(`
        DELETE FROM jobs
        WHERE expiresAt IS NOT NULL AND expiresAt <= ?
      `);

      const result = stmt.run(now);
      const deleted = result.changes;

      if (deleted > 0) {
        this.logger.log(`Cleared ${deleted} expired jobs`);
      }

      return deleted;
    } catch (error: any) {
      this.logger.error(`Failed to clear expired jobs: ${error.message}`);
      return 0;
    }
  }
}
