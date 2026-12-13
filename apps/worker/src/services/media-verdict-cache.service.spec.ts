import { Test, TestingModule } from '@nestjs/testing';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MediaVerdictCacheService } from './media-verdict-cache.service';
import { PrismaService } from '../database/prisma.service';

describe('MediaVerdictCacheService', () => {
  let service: MediaVerdictCacheService;
  let prismaMock: {
    mediaVerdictCache: {
      findUnique: jest.Mock;
      update: jest.Mock;
      upsert: jest.Mock;
    };
  };
  let tmp: string;

  beforeEach(async () => {
    prismaMock = {
      mediaVerdictCache: {
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MediaVerdictCacheService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();
    service = module.get(MediaVerdictCacheService);
    tmp = mkdtempSync(join(tmpdir(), 'verdict-cache-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  describe('hashFile', () => {
    it('produces a stable sha256 for identical bytes and differs for different bytes', async () => {
      const a1 = join(tmp, 'a1.bin');
      const a2 = join(tmp, 'a2.bin');
      const b = join(tmp, 'b.bin');
      writeFileSync(a1, 'same bytes');
      writeFileSync(a2, 'same bytes');
      writeFileSync(b, 'other bytes');

      const h1 = await service.hashFile(a1);
      const h2 = await service.hashFile(a2);
      const hb = await service.hashFile(b);

      expect(h1).toBe(h2);
      expect(h1).not.toBe(hb);
      expect(h1).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  describe('lookup', () => {
    it('returns a hit and bumps hit bookkeeping when prompt version matches', async () => {
      prismaMock.mediaVerdictCache.findUnique.mockResolvedValue({
        category: 'PROFANITY',
        confidence: 82,
        reasoning: 'meme caption',
        promptVersion: 'v3',
      });

      const hit = await service.lookup('acc-1', 'hash-1', 'v3');

      expect(hit).toEqual({ category: 'PROFANITY', confidence: 82, reasoning: 'meme caption' });
      expect(prismaMock.mediaVerdictCache.update).toHaveBeenCalledTimes(1);
    });

    it('treats a prompt-version mismatch as a miss (no stale verdicts)', async () => {
      prismaMock.mediaVerdictCache.findUnique.mockResolvedValue({
        category: 'PROFANITY',
        confidence: 82,
        reasoning: 'r',
        promptVersion: 'v2',
      });

      const hit = await service.lookup('acc-1', 'hash-1', 'v3');

      expect(hit).toBeNull();
      expect(prismaMock.mediaVerdictCache.update).not.toHaveBeenCalled();
    });

    it('returns null on a cold miss', async () => {
      prismaMock.mediaVerdictCache.findUnique.mockResolvedValue(null);
      expect(await service.lookup('acc-1', 'hash-1', 'v3')).toBeNull();
    });

    it('maps an unknown stored category to null benign', async () => {
      prismaMock.mediaVerdictCache.findUnique.mockResolvedValue({
        category: 'NOT_A_REAL_CATEGORY',
        confidence: 40,
        reasoning: 'r',
        promptVersion: 'v3',
      });
      const hit = await service.lookup('acc-1', 'hash-1', 'v3');
      expect(hit?.category).toBeNull();
    });

    it('never throws when the DB errors — returns a miss', async () => {
      prismaMock.mediaVerdictCache.findUnique.mockRejectedValue(new Error('db down'));
      expect(await service.lookup('acc-1', 'hash-1', 'v3')).toBeNull();
    });
  });

  describe('store', () => {
    it('upserts the verdict keyed on account + hash', async () => {
      await service.store(
        'acc-1',
        'hash-1',
        { category: null, confidence: 10, reasoning: 'safe' },
        'v3',
        'magenli-vision',
      );
      const call = prismaMock.mediaVerdictCache.upsert.mock.calls[0][0];
      expect(call.where).toEqual({ accountId_contentHash: { accountId: 'acc-1', contentHash: 'hash-1' } });
      expect(call.create).toMatchObject({ category: null, confidence: 10, promptVersion: 'v3', model: 'magenli-vision' });
    });

    it('never throws when the DB errors', async () => {
      prismaMock.mediaVerdictCache.upsert.mockRejectedValue(new Error('db down'));
      await expect(
        service.store('acc-1', 'h', { category: null, confidence: 0, reasoning: '' }, 'v3', null),
      ).resolves.toBeUndefined();
    });
  });
});
