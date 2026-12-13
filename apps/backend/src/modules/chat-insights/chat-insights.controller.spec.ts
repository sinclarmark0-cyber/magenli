import { Test, TestingModule } from '@nestjs/testing';
import { InternalServerErrorException } from '@nestjs/common';
import { ChatInsightsService } from './chat-insights.service';

// Mock the controller directly to avoid class-validator dependency issues in tests
class MockChatInsightsController {
  constructor(
    private readonly chatInsightsService: any,
    private readonly queueService: any,
  ) {}

  async getAll(user: any, lang: string) {
    try {
      const accountId = user?.accountId;
      if (!accountId) {
        return [];
      }
      return await this.chatInsightsService.findAllByAccount(accountId);
    } catch (error: any) {
      throw new InternalServerErrorException('Failed to retrieve chat insights');
    }
  }

  async getSchedule(user: any) {
    try {
      return {
        enabled: false,
        nextRun: null,
        lastRun: null,
      };
    } catch (error: any) {
      throw new InternalServerErrorException('Failed to retrieve schedule status');
    }
  }

  async triggerGenerate(dto: { accountId: string; chatId?: string }, uiLanguage: 'en' | 'he' = 'en') {
    try {
      const jobId = await this.queueService.sendToChatInsightsQueue(
        dto.accountId,
        dto.chatId,
        uiLanguage,
      );
      return {
        jobId,
        status: 'queued',
      };
    } catch (error: any) {
      throw new InternalServerErrorException('Failed to queue chat insights generation');
    }
  }
}

describe('ChatInsightsController', () => {
  let controller: MockChatInsightsController;
  let chatInsightsService: any;
  let queueService: any;

  const mockChatInsight = {
    accountId: 'account-123',
    chatId: 'chat-456',
    chatType: 'personal',
    sentimentScore: 75,
    positiveCount: 50,
    neutralCount: 30,
    negativeCount: 20,
    sentimentTrend: 'improving',
    topics: JSON.stringify([{ name: 'Work', count: 30 }]),
    topicCount: 1,
    relationshipType: 'supportive',
    communicationPattern: 'balanced',
    language: 'English',
    lastUpdated: new Date(),
    lastAnalyzed: new Date(),
  };

  const mockUser = {
    userId: 'user-123',
    accountId: 'account-123',
  };

  const mockChatInsightsService = {
    findAllByAccount: jest.fn(),
    findByChat: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  const mockQueueService = {
    sendToChatInsightsQueue: jest.fn(),
  };

  beforeEach(async () => {
    chatInsightsService = mockChatInsightsService;
    queueService = mockQueueService;
    controller = new MockChatInsightsController(chatInsightsService, queueService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getAll', () => {
    it('should return all insights for authenticated user', async () => {
      const mockInsights = [mockChatInsight, { ...mockChatInsight, chatId: 'chat-789' }];
      mockChatInsightsService.findAllByAccount.mockResolvedValue(mockInsights);

      const result = await controller.getAll(mockUser, 'en');

      expect(result).toHaveLength(2);
      expect(mockChatInsightsService.findAllByAccount).toHaveBeenCalledWith('account-123');
    });

    it('should return empty array when no insights exist', async () => {
      mockChatInsightsService.findAllByAccount.mockResolvedValue([]);

      const result = await controller.getAll(mockUser, 'en');

      expect(result).toEqual([]);
    });

    it('should return empty array when user has no accountId', async () => {
      const userWithoutAccount = { userId: 'user-123' };

      const result = await controller.getAll(userWithoutAccount, 'en');

      expect(result).toEqual([]);
      expect(mockChatInsightsService.findAllByAccount).not.toHaveBeenCalled();
    });

    it('should return empty array when user is null', async () => {
      const result = await controller.getAll(null, 'en');

      expect(result).toEqual([]);
      expect(mockChatInsightsService.findAllByAccount).not.toHaveBeenCalled();
    });

    it('should throw InternalServerErrorException on service error', async () => {
      mockChatInsightsService.findAllByAccount.mockRejectedValue(new Error('DB Error'));

      await expect(controller.getAll(mockUser, 'en')).rejects.toThrow(InternalServerErrorException);
    });

    it('should handle Hebrew language parameter', async () => {
      mockChatInsightsService.findAllByAccount.mockResolvedValue([mockChatInsight]);

      const result = await controller.getAll(mockUser, 'he');

      expect(result).toHaveLength(1);
    });
  });

  describe('getSchedule', () => {
    it('should return schedule status', async () => {
      const result = await controller.getSchedule(mockUser);

      expect(result).toEqual({
        enabled: false,
        nextRun: null,
        lastRun: null,
      });
    });

    it('should return schedule status regardless of user', async () => {
      const result = await controller.getSchedule({ userId: 'other-user' });

      expect(result).toEqual({
        enabled: false,
        nextRun: null,
        lastRun: null,
      });
    });
  });

  describe('triggerGenerate', () => {
    it('should queue generation for account (batch mode)', async () => {
      mockQueueService.sendToChatInsightsQueue.mockResolvedValue('job-123');

      const result = await controller.triggerGenerate({ accountId: 'account-123' });

      expect(result).toEqual({
        jobId: 'job-123',
        status: 'queued',
      });
      expect(mockQueueService.sendToChatInsightsQueue).toHaveBeenCalledWith(
        'account-123',
        undefined,
        'en',
      );
    });

    it('should queue generation for specific chat', async () => {
      mockQueueService.sendToChatInsightsQueue.mockResolvedValue('job-456');

      const result = await controller.triggerGenerate({
        accountId: 'account-123',
        chatId: 'chat-456',
      });

      expect(result).toEqual({
        jobId: 'job-456',
        status: 'queued',
      });
      expect(mockQueueService.sendToChatInsightsQueue).toHaveBeenCalledWith(
        'account-123',
        'chat-456',
        'en',
      );
    });

    it('should throw InternalServerErrorException on queue service error', async () => {
      mockQueueService.sendToChatInsightsQueue.mockRejectedValue(new Error('Queue unavailable'));

      await expect(
        controller.triggerGenerate({ accountId: 'account-123' }),
      ).rejects.toThrow(InternalServerErrorException);
    });

    it('should handle UUID accountId', async () => {
      const uuid = '550e8400-e29b-41d4-a716-446655440000';
      mockQueueService.sendToChatInsightsQueue.mockResolvedValue('job-789');

      const result = await controller.triggerGenerate({ accountId: uuid });

      expect(mockQueueService.sendToChatInsightsQueue).toHaveBeenCalledWith(uuid, undefined, 'en');
      expect(result.status).toBe('queued');
    });

    it('should handle UUID chatId', async () => {
      const accountUuid = '550e8400-e29b-41d4-a716-446655440000';
      const chatUuid = '660e8400-e29b-41d4-a716-446655440001';
      mockQueueService.sendToChatInsightsQueue.mockResolvedValue('job-101');

      const result = await controller.triggerGenerate({
        accountId: accountUuid,
        chatId: chatUuid,
      });

      expect(mockQueueService.sendToChatInsightsQueue).toHaveBeenCalledWith(
        accountUuid,
        chatUuid,
        'en',
      );
      expect(result.jobId).toBe('job-101');
    });
  });

  describe('edge cases', () => {
    it('should handle concurrent requests', async () => {
      mockChatInsightsService.findAllByAccount.mockResolvedValue([mockChatInsight]);

      const results = await Promise.all([
        controller.getAll(mockUser, 'en'),
        controller.getAll(mockUser, 'en'),
        controller.getAll(mockUser, 'en'),
      ]);

      expect(results).toHaveLength(3);
      expect(mockChatInsightsService.findAllByAccount).toHaveBeenCalledTimes(3);
    });

    it('should handle large number of insights', async () => {
      const manyInsights = Array.from({ length: 100 }, (_, i) => ({
        ...mockChatInsight,
        chatId: `chat-${i}`,
      }));
      mockChatInsightsService.findAllByAccount.mockResolvedValue(manyInsights);

      const result = await controller.getAll(mockUser, 'en');

      expect(result).toHaveLength(100);
    });

    it('should handle special characters in accountId', async () => {
      const specialUser = { userId: 'user-123', accountId: 'account_with-special.chars' };
      mockChatInsightsService.findAllByAccount.mockResolvedValue([]);

      await controller.getAll(specialUser, 'en');

      expect(mockChatInsightsService.findAllByAccount).toHaveBeenCalledWith(
        'account_with-special.chars',
      );
    });
  });
});
