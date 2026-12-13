import { Test, TestingModule } from '@nestjs/testing';
import { ChatInsightsService, CreateChatInsightDto, UpdateChatInsightDto } from './chat-insights.service';
import { PrismaService } from '../../database/prisma.service';

describe('ChatInsightsService', () => {
  let service: ChatInsightsService;
  let prismaService: PrismaService;

  const mockChatInsight = {
    accountId: 'account-1',
    chatId: 'chat-123',
    chatType: 'personal',
    sentimentScore: 75,
    positiveCount: 50,
    neutralCount: 30,
    negativeCount: 20,
    sentimentTrend: 'improving',
    topics: JSON.stringify([
      { name: 'Work', count: 30 },
      { name: 'Family', count: 25 },
      { name: 'Sports', count: 15 },
    ]),
    topicCount: 3,
    relationshipType: 'supportive',
    communicationPattern: 'balanced',
    avgResponseTime: 5,
    messageBalance: JSON.stringify({ userPercentage: 55, contactPercentage: 45 }),
    relationshipNote: 'Healthy and supportive communication pattern.',
    language: 'English',
    lastUpdated: new Date('2024-01-15'),
    lastAnalyzed: new Date('2024-01-15'),
  };

  const mockPrismaService = {
    chatInsights: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatInsightsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<ChatInsightsService>(ChatInsightsService);
    prismaService = module.get<PrismaService>(PrismaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('findAllByAccount', () => {
    it('should return all insights for an account', async () => {
      const mockInsights = [mockChatInsight, { ...mockChatInsight, chatId: 'chat-456' }];
      mockPrismaService.chatInsights.findMany.mockResolvedValue(mockInsights);

      const result = await service.findAllByAccount('account-1');

      expect(result).toEqual(mockInsights);
      expect(prismaService.chatInsights.findMany).toHaveBeenCalledWith({
        where: { accountId: 'account-1' },
        orderBy: { lastAnalyzed: 'desc' },
      });
    });

    it('should return empty array when no insights exist', async () => {
      mockPrismaService.chatInsights.findMany.mockResolvedValue([]);

      const result = await service.findAllByAccount('account-1');

      expect(result).toEqual([]);
    });

    it('should throw error on database failure', async () => {
      mockPrismaService.chatInsights.findMany.mockRejectedValue(new Error('DB connection failed'));

      await expect(service.findAllByAccount('account-1')).rejects.toThrow('DB connection failed');
    });
  });

  describe('findByChat', () => {
    it('should return insight for specific chat', async () => {
      mockPrismaService.chatInsights.findUnique.mockResolvedValue(mockChatInsight);

      const result = await service.findByChat('account-1', 'chat-123');

      expect(result).toEqual(mockChatInsight);
      expect(prismaService.chatInsights.findUnique).toHaveBeenCalledWith({
        where: {
          accountId_chatId: {
            accountId: 'account-1',
            chatId: 'chat-123',
          },
        },
      });
    });

    it('should return null when insight not found', async () => {
      mockPrismaService.chatInsights.findUnique.mockResolvedValue(null);

      const result = await service.findByChat('account-1', 'non-existent');

      expect(result).toBeNull();
    });

    it('should throw error on database failure', async () => {
      mockPrismaService.chatInsights.findUnique.mockRejectedValue(new Error('Query timeout'));

      await expect(service.findByChat('account-1', 'chat-123')).rejects.toThrow('Query timeout');
    });
  });

  describe('create', () => {
    it('should create a new chat insight', async () => {
      const createDto: CreateChatInsightDto = {
        accountId: 'account-1',
        chatId: 'chat-new',
        chatType: 'group',
        sentimentScore: 60,
        positiveCount: 40,
        neutralCount: 35,
        negativeCount: 25,
        sentimentTrend: 'stable',
        topics: JSON.stringify([{ name: 'Project', count: 50 }]),
        topicCount: 1,
        relationshipType: 'professional',
        communicationPattern: 'balanced',
        language: 'Hebrew',
      };

      const createdInsight = { ...createDto, lastUpdated: new Date(), lastAnalyzed: new Date() };
      mockPrismaService.chatInsights.create.mockResolvedValue(createdInsight);

      const result = await service.create(createDto);

      expect(result).toEqual(createdInsight);
      expect(prismaService.chatInsights.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          accountId: 'account-1',
          chatId: 'chat-new',
          chatType: 'group',
        }),
      });
    });

    it('should create insight with minimal data', async () => {
      const minimalDto: CreateChatInsightDto = {
        accountId: 'account-1',
        chatId: 'chat-minimal',
      };

      mockPrismaService.chatInsights.create.mockResolvedValue({
        ...minimalDto,
        lastUpdated: new Date(),
        lastAnalyzed: new Date(),
      });

      const result = await service.create(minimalDto);

      expect(result.accountId).toBe('account-1');
      expect(result.chatId).toBe('chat-minimal');
    });

    it('should throw error on duplicate key', async () => {
      const createDto: CreateChatInsightDto = {
        accountId: 'account-1',
        chatId: 'existing-chat',
      };

      mockPrismaService.chatInsights.create.mockRejectedValue(
        new Error('Unique constraint failed on the fields: (`accountId`,`chatId`)'),
      );

      await expect(service.create(createDto)).rejects.toThrow('Unique constraint failed');
    });

    it('should throw error on database failure', async () => {
      const createDto: CreateChatInsightDto = {
        accountId: 'account-1',
        chatId: 'chat-new',
      };

      mockPrismaService.chatInsights.create.mockRejectedValue(new Error('Connection refused'));

      await expect(service.create(createDto)).rejects.toThrow('Connection refused');
    });
  });

  describe('update', () => {
    it('should update an existing chat insight', async () => {
      const updateDto: UpdateChatInsightDto = {
        sentimentScore: 85,
        sentimentTrend: 'improving',
      };

      const updatedInsight = {
        ...mockChatInsight,
        ...updateDto,
        lastUpdated: new Date(),
      };
      mockPrismaService.chatInsights.update.mockResolvedValue(updatedInsight);

      const result = await service.update('account-1', 'chat-123', updateDto);

      expect(result.sentimentScore).toBe(85);
      expect(result.sentimentTrend).toBe('improving');
      expect(prismaService.chatInsights.update).toHaveBeenCalledWith({
        where: {
          accountId_chatId: {
            accountId: 'account-1',
            chatId: 'chat-123',
          },
        },
        data: expect.objectContaining({
          sentimentScore: 85,
          sentimentTrend: 'improving',
          lastUpdated: expect.any(Date),
        }),
      });
    });

    it('should update multiple fields', async () => {
      const updateDto: UpdateChatInsightDto = {
        sentimentScore: 90,
        positiveCount: 80,
        neutralCount: 15,
        negativeCount: 5,
        sentimentTrend: 'improving',
        topics: JSON.stringify([{ name: 'New Topic', count: 100 }]),
        topicCount: 1,
      };

      mockPrismaService.chatInsights.update.mockResolvedValue({
        ...mockChatInsight,
        ...updateDto,
        lastUpdated: new Date(),
      });

      const result = await service.update('account-1', 'chat-123', updateDto);

      expect(result.sentimentScore).toBe(90);
      expect(result.topicCount).toBe(1);
    });

    it('should throw error when insight not found', async () => {
      const updateDto: UpdateChatInsightDto = { sentimentScore: 50 };

      mockPrismaService.chatInsights.update.mockRejectedValue(
        new Error('Record to update not found'),
      );

      await expect(service.update('account-1', 'non-existent', updateDto)).rejects.toThrow(
        'Record to update not found',
      );
    });

    it('should throw error on database failure', async () => {
      const updateDto: UpdateChatInsightDto = { sentimentScore: 50 };

      mockPrismaService.chatInsights.update.mockRejectedValue(new Error('Deadlock detected'));

      await expect(service.update('account-1', 'chat-123', updateDto)).rejects.toThrow(
        'Deadlock detected',
      );
    });
  });

  describe('delete', () => {
    it('should delete a chat insight', async () => {
      mockPrismaService.chatInsights.delete.mockResolvedValue(mockChatInsight);

      const result = await service.delete('account-1', 'chat-123');

      expect(result).toEqual({ accountId: 'account-1', chatId: 'chat-123' });
      expect(prismaService.chatInsights.delete).toHaveBeenCalledWith({
        where: {
          accountId_chatId: {
            accountId: 'account-1',
            chatId: 'chat-123',
          },
        },
      });
    });

    it('should throw error when insight not found', async () => {
      mockPrismaService.chatInsights.delete.mockRejectedValue(
        new Error('Record to delete does not exist'),
      );

      await expect(service.delete('account-1', 'non-existent')).rejects.toThrow(
        'Record to delete does not exist',
      );
    });

    it('should throw error on database failure', async () => {
      mockPrismaService.chatInsights.delete.mockRejectedValue(new Error('Foreign key constraint'));

      await expect(service.delete('account-1', 'chat-123')).rejects.toThrow(
        'Foreign key constraint',
      );
    });
  });

  describe('edge cases', () => {
    it('should handle Hebrew language insights', async () => {
      const hebrewInsight = {
        ...mockChatInsight,
        language: 'Hebrew',
        topics: JSON.stringify([
          { name: 'עבודה', count: 30 },
          { name: 'משפחה', count: 25 },
        ]),
        relationshipNote: 'תקשורת בריאה ותומכת.',
      };
      mockPrismaService.chatInsights.findUnique.mockResolvedValue(hebrewInsight);

      const result = await service.findByChat('account-1', 'chat-hebrew');

      expect(result?.language).toBe('Hebrew');
      expect(result?.relationshipNote).toContain('תקשורת');
    });

    it('should handle null optional fields', async () => {
      const minimalInsight = {
        accountId: 'account-1',
        chatId: 'chat-minimal',
        chatType: null,
        sentimentScore: null,
        positiveCount: null,
        neutralCount: null,
        negativeCount: null,
        sentimentTrend: null,
        topics: null,
        topicCount: null,
        relationshipType: null,
        communicationPattern: null,
        avgResponseTime: null,
        messageBalance: null,
        relationshipNote: null,
        language: null,
        lastUpdated: null,
        lastAnalyzed: null,
      };
      mockPrismaService.chatInsights.findUnique.mockResolvedValue(minimalInsight);

      const result = await service.findByChat('account-1', 'chat-minimal');

      expect(result?.accountId).toBe('account-1');
      expect(result?.sentimentScore).toBeNull();
    });

    it('should handle special characters in chatId', async () => {
      const specialChatId = 'group@123_special-chat!';
      mockPrismaService.chatInsights.findUnique.mockResolvedValue({
        ...mockChatInsight,
        chatId: specialChatId,
      });

      const result = await service.findByChat('account-1', specialChatId);

      expect(result?.chatId).toBe(specialChatId);
    });

    it('should handle very large sentiment counts', async () => {
      const largeCountInsight = {
        ...mockChatInsight,
        positiveCount: 10000,
        neutralCount: 5000,
        negativeCount: 2000,
      };
      mockPrismaService.chatInsights.findUnique.mockResolvedValue(largeCountInsight);

      const result = await service.findByChat('account-1', 'chat-large');

      expect(result?.positiveCount).toBe(10000);
    });

    it('should handle extreme sentiment scores', async () => {
      const extremeScoreInsight = {
        ...mockChatInsight,
        sentimentScore: -100,
      };
      mockPrismaService.chatInsights.findUnique.mockResolvedValue(extremeScoreInsight);

      const result = await service.findByChat('account-1', 'chat-extreme');

      expect(result?.sentimentScore).toBe(-100);
    });
  });
});
