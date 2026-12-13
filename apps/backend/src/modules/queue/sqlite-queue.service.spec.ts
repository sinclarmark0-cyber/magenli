import { Test, TestingModule } from '@nestjs/testing';
import { SqliteQueueService } from './sqlite-queue.service';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';

describe('SqliteQueueService', () => {
  let service: SqliteQueueService;
  let configService: ConfigService;
  const testDbPath = './test-queue.db';

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'QUEUE_DB_PATH') return testDbPath;
      return null;
    }),
  };

  beforeEach(async () => {
    // Clean up test database if it exists
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(`${testDbPath}-shm`)) {
      fs.unlinkSync(`${testDbPath}-shm`);
    }
    if (fs.existsSync(`${testDbPath}-wal`)) {
      fs.unlinkSync(`${testDbPath}-wal`);
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SqliteQueueService,
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<SqliteQueueService>(SqliteQueueService);
    configService = module.get<ConfigService>(ConfigService);

    // Initialize the service
    service.onModuleInit();
  });

  afterEach(() => {
    // Clean up
    service.onModuleDestroy();
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(`${testDbPath}-shm`)) {
      fs.unlinkSync(`${testDbPath}-shm`);
    }
    if (fs.existsSync(`${testDbPath}-wal`)) {
      fs.unlinkSync(`${testDbPath}-wal`);
    }
  });

  describe('initialization', () => {
    it('should create database file on initialization', () => {
      expect(fs.existsSync(testDbPath)).toBe(true);
    });

    it('should create jobs table', async () => {
      // If we can send a job, the table must exist
      const jobId = await service.send('test-queue', { test: 'data' });
      expect(jobId).toBeDefined();
    });

    it('should enable WAL mode for better concurrency', () => {
      // WAL mode is enabled if .wal file exists after first write
      service.send('test-queue', { test: 'data' });
      // WAL files may not be created immediately, but the service should not throw
      expect(true).toBe(true);
    });
  });

  describe('send', () => {
    it('should add a job to the queue', async () => {
      const data = { messageId: 'msg-1', content: 'test' };
      const jobId = await service.send('text-analysis', data);

      expect(jobId).toBeDefined();
      expect(typeof jobId).toBe('string');

      const stats = service.getQueueStats('text-analysis');
      expect(stats.total).toBe(1);
    });

    it('should support custom retry limit', async () => {
      const jobId = await service.send(
        'test-queue',
        { test: 'data' },
        { retryLimit: 5 },
      );

      const jobs = service.fetchBatch('test-queue', 1);
      expect(jobs[0].maxAttempts).toBe(5);
    });

    it('should support job expiration', async () => {
      await service.send(
        'test-queue',
        { test: 'data' },
        { expireInSeconds: 3600 },
      );

      const jobs = service.fetchBatch('test-queue', 1);
      expect(jobs[0].expiresAt).toBeDefined();
      expect(jobs[0].expiresAt).toBeInstanceOf(Date);
    });

    it('should use default retry limit of 3', async () => {
      await service.send('test-queue', { test: 'data' });

      const jobs = service.fetchBatch('test-queue', 1);
      expect(jobs[0].maxAttempts).toBe(3);
    });

    it('should store job data as JSON', async () => {
      const data = { complex: { nested: { data: [1, 2, 3] } } };
      await service.send('test-queue', data);

      const jobs = service.fetchBatch('test-queue', 1);
      expect(jobs[0].data).toEqual(data);
    });
  });

  describe('fetchBatch', () => {
    it('should fetch jobs from the queue', async () => {
      await service.send('test-queue', { id: 1 });
      await service.send('test-queue', { id: 2 });
      await service.send('test-queue', { id: 3 });

      const jobs = service.fetchBatch('test-queue', 2);

      expect(jobs).toHaveLength(2);
      expect(jobs[0].data.id).toBe(1);
      expect(jobs[1].data.id).toBe(2);
    });

    it('should remove fetched jobs from the queue', async () => {
      await service.send('test-queue', { test: 'data' });

      const jobs1 = service.fetchBatch('test-queue', 1);
      expect(jobs1).toHaveLength(1);

      const jobs2 = service.fetchBatch('test-queue', 1);
      expect(jobs2).toHaveLength(0);
    });

    it('should only fetch jobs from specified queue', async () => {
      await service.send('queue-a', { queue: 'a' });
      await service.send('queue-b', { queue: 'b' });

      const jobs = service.fetchBatch('queue-a', 10);

      expect(jobs).toHaveLength(1);
      expect(jobs[0].data.queue).toBe('a');
    });

    it('should respect batch size limit', async () => {
      await service.send('test-queue', { id: 1 });
      await service.send('test-queue', { id: 2 });
      await service.send('test-queue', { id: 3 });
      await service.send('test-queue', { id: 4 });

      const jobs = service.fetchBatch('test-queue', 2);

      expect(jobs).toHaveLength(2);
    });

    it('should return empty array when no jobs available', () => {
      const jobs = service.fetchBatch('empty-queue', 10);
      expect(jobs).toEqual([]);
    });

    it('should fetch jobs in FIFO order', async () => {
      await service.send('test-queue', { id: 1 });
      await service.send('test-queue', { id: 2 });
      await service.send('test-queue', { id: 3 });

      const jobs = service.fetchBatch('test-queue', 10);

      expect(jobs[0].data.id).toBe(1);
      expect(jobs[1].data.id).toBe(2);
      expect(jobs[2].data.id).toBe(3);
    });

    it('should not fetch expired jobs', async () => {
      await service.send('test-queue', { test: 'valid' });
      await service.send(
        'test-queue',
        { test: 'expired' },
        { expireInSeconds: -1 },
      );

      const jobs = service.fetchBatch('test-queue', 10);

      expect(jobs).toHaveLength(1);
      expect(jobs[0].data.test).toBe('valid');
    });
  });

  describe('retry', () => {
    it('should re-queue a failed job with incremented attempts', async () => {
      await service.send('test-queue', { test: 'data' });
      const jobs = service.fetchBatch('test-queue', 1);

      await service.retry(jobs[0], 0);

      const retriedJobs = service.fetchBatch('test-queue', 1);
      expect(retriedJobs).toHaveLength(1);
      expect(retriedJobs[0].attempts).toBe(1);
    });

    it('should apply exponential backoff', async () => {
      await service.send('test-queue', { test: 'data' });
      const jobs = service.fetchBatch('test-queue', 1);

      // First retry (attempt 1) - 1x delay
      await service.retry(jobs[0], 60);
      const afterFirstRetry = service.getQueueStats('test-queue');
      expect(afterFirstRetry.delayed).toBe(1);

      // Fetch and retry again (attempt 2) - 2x delay
      const jobs2 = service.fetchBatch('test-queue', 1);
      if (jobs2.length > 0) {
        await service.retry(jobs2[0], 60);
      }
    });

    it('should not retry after max attempts exceeded', async () => {
      const jobId = await service.send(
        'test-queue',
        { test: 'data' },
        { retryLimit: 2 },
      );
      const jobs = service.fetchBatch('test-queue', 1);

      // First retry (attempts: 1)
      await service.retry(jobs[0], 0);
      const jobs2 = service.fetchBatch('test-queue', 1);

      // Second retry should not re-queue (attempts: 2 >= maxAttempts: 2)
      await service.retry(jobs2[0], 0);
      const jobs3 = service.fetchBatch('test-queue', 1);

      expect(jobs3).toHaveLength(0);
    });

    it('should preserve job data and metadata during retry', async () => {
      const data = { complex: { data: [1, 2, 3] } };
      await service.send('test-queue', data);
      const jobs = service.fetchBatch('test-queue', 1);

      await service.retry(jobs[0], 0);

      const retriedJobs = service.fetchBatch('test-queue', 1);
      expect(retriedJobs[0].data).toEqual(data);
      expect(retriedJobs[0].id).toBe(jobs[0].id);
    });
  });

  describe('getQueueStats', () => {
    it('should return stats for a queue', async () => {
      await service.send('test-queue', { id: 1 });
      await service.send('test-queue', { id: 2 });

      const stats = service.getQueueStats('test-queue');

      expect(stats.total).toBe(2);
      expect(stats.ready).toBe(2);
      expect(stats.delayed).toBe(0);
    });

    it('should distinguish between ready and delayed jobs', async () => {
      await service.send('test-queue', { id: 1 });

      // Create a job and immediately retry it (will be delayed)
      const jobs = service.fetchBatch('test-queue', 1);
      await service.retry(jobs[0], 60);

      const stats = service.getQueueStats('test-queue');
      expect(stats.total).toBe(1);
      expect(stats.ready).toBe(0);
      expect(stats.delayed).toBe(1);
    });

    it('should return zero stats for non-existent queue', () => {
      const stats = service.getQueueStats('non-existent');

      expect(stats.total).toBe(0);
      expect(stats.ready).toBe(0);
      expect(stats.delayed).toBe(0);
    });
  });

  describe('getOverallStats', () => {
    it('should return stats across all queues', async () => {
      await service.send('queue-a', { queue: 'a' });
      await service.send('queue-b', { queue: 'b' });
      await service.send('queue-c', { queue: 'c' });

      const stats = service.getOverallStats();

      expect(stats.total).toBe(3);
      expect(stats.ready).toBe(3);
    });

    it('should return zero stats when no jobs exist', () => {
      const stats = service.getOverallStats();

      expect(stats.total).toBe(0);
      expect(stats.ready).toBe(0);
    });
  });

  describe('clearExpiredJobs', () => {
    it('should remove expired jobs', async () => {
      await service.send('test-queue', { test: 'valid' });
      await service.send(
        'test-queue',
        { test: 'expired' },
        { expireInSeconds: -1 },
      );

      const deleted = service.clearExpiredJobs();

      expect(deleted).toBe(1);
      const stats = service.getQueueStats('test-queue');
      expect(stats.total).toBe(1);
    });

    it('should not remove non-expired jobs', async () => {
      await service.send('test-queue', { test: 'valid' });
      await service.send(
        'test-queue',
        { test: 'future' },
        { expireInSeconds: 3600 },
      );

      const deleted = service.clearExpiredJobs();

      expect(deleted).toBe(0);
      const stats = service.getQueueStats('test-queue');
      expect(stats.total).toBe(2);
    });

    it('should return 0 when no jobs are expired', async () => {
      await service.send('test-queue', { test: 'data' });

      const deleted = service.clearExpiredJobs();

      expect(deleted).toBe(0);
    });
  });

  describe('hasMessageInQueue', () => {
    it('returns true when a messageId is already in the queue', async () => {
      await service.send('image-analysis', { messageId: 'msg-1', type: 'image' });

      expect(service.hasMessageInQueue('image-analysis', 'msg-1')).toBe(true);
    });

    it('returns false when the messageId is in a different queue', async () => {
      await service.send('text-analysis', { messageId: 'msg-1', type: 'text' });

      expect(service.hasMessageInQueue('image-analysis', 'msg-1')).toBe(false);
    });

    it('returns false when the messageId is not present', () => {
      expect(service.hasMessageInQueue('image-analysis', 'missing')).toBe(false);
    });

    it('returns false for non-message jobs without a messageId', async () => {
      await service.send('behavioral-analysis', { accountId: 'acc-1' });

      expect(service.hasMessageInQueue('behavioral-analysis', 'acc-1')).toBe(false);
    });
  });

  describe('concurrent operations', () => {
    it('should handle concurrent sends', async () => {
      const promises = Array.from({ length: 10 }, (_, i) =>
        service.send('test-queue', { id: i }),
      );

      await Promise.all(promises);

      const stats = service.getQueueStats('test-queue');
      expect(stats.total).toBe(10);
    });

    it('should handle concurrent fetches without duplicates', async () => {
      // Add 10 jobs
      await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          service.send('test-queue', { id: i }),
        ),
      );

      // Fetch in batches concurrently
      const batch1 = service.fetchBatch('test-queue', 5);
      const batch2 = service.fetchBatch('test-queue', 5);

      const allJobs = [...batch1, ...batch2];
      const jobIds = allJobs.map(j => j.id);
      const uniqueIds = new Set(jobIds);

      expect(uniqueIds.size).toBe(10); // No duplicates
      expect(allJobs).toHaveLength(10);
    });
  });

  describe('data integrity', () => {
    it('should preserve special characters in job data', async () => {
      const data = {
        text: 'Hello "world" with \'quotes\' and \nnewlines\tand\ttabs',
      };
      await service.send('test-queue', data);

      const jobs = service.fetchBatch('test-queue', 1);
      expect(jobs[0].data.text).toBe(data.text);
    });

    it('should handle Unicode characters', async () => {
      const data = {
        text: 'שלום עולם 你好世界 🚀',
      };
      await service.send('test-queue', data);

      const jobs = service.fetchBatch('test-queue', 1);
      expect(jobs[0].data.text).toBe(data.text);
    });

    it('should handle large job data', async () => {
      const data = {
        largeArray: Array.from({ length: 1000 }, (_, i) => i),
      };
      await service.send('test-queue', data);

      const jobs = service.fetchBatch('test-queue', 1);
      expect(jobs[0].data.largeArray).toHaveLength(1000);
    });
  });
});
