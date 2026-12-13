import { Test, TestingModule } from '@nestjs/testing';
import { DetectionService } from './detection.service';
import { PrismaService } from '../../database/prisma.service';

describe('DetectionService', () => {
  let service: DetectionService;
  let prismaService: PrismaService;

  const mockDetection = {
    id: 'detection-1',
    userId: 'user-1',
    accountId: 'account-1',
    messageId: 'msg-1',
    category: 'SEXUAL_CONTENT',
    confidence: 85,
    reason: 'Explicit content detected',
    userFeedback: null,
    createdAt: new Date('2024-01-15'),
    Message: {
      id: 'msg-1',
      chatId: 'chat-1',
      senderId: 'sender-1',
      senderName: 'John Doe',
      chatName: 'Private Chat',
      timestamp: new Date('2024-01-15'),
      type: 'text',
      content: 'Test message',
    },
  };

  const mockPrismaService = {
    detection: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
      aggregate: jest.fn(),
      update: jest.fn(),
    },
    message: {
      aggregate: jest.fn(),
    },
    $queryRaw: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DetectionService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<DetectionService>(DetectionService);
    prismaService = module.get<PrismaService>(PrismaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getDetections', () => {
    it('should return paginated detections for a user', async () => {
      const detections = [mockDetection];
      mockPrismaService.detection.findMany.mockResolvedValue(detections);
      mockPrismaService.detection.count.mockResolvedValue(1);

      const result = await service.getDetections('user-1', 1, 20);

      expect(result).toEqual({
        data: detections,
        total: 1,
        page: 1,
        limit: 20,
        totalPages: 1,
      });
    });

    it('should filter by account ID when provided', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(0);

      await service.getDetections('user-1', 1, 20, undefined, 'account-1');

      expect(mockPrismaService.detection.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: 'user-1',
          accountId: 'account-1',
        }),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: 0,
        take: 20,
      });
    });

    it('should filter by category when provided', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(0);

      await service.getDetections('user-1', 1, 20, 'SEXUAL_CONTENT');

      expect(mockPrismaService.detection.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: 'user-1',
          category: 'SEXUAL_CONTENT',
        }),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: 0,
        take: 20,
      });
    });

    it('should filter by multiple categories when comma-separated category is provided', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(0);

      await service.getDetections('user-1', 1, 20, 'PROFANITY,RUDE_DISRESPECTFUL');

      expect(mockPrismaService.detection.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: 'user-1',
          category: { in: ['PROFANITY', 'RUDE_DISRESPECTFUL'] },
        }),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: 0,
        take: 20,
      });
    });

    it('should keep exact-match behavior for a single category', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(0);

      await service.getDetections('user-1', 1, 20, 'PROFANITY');

      expect(mockPrismaService.detection.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: 'user-1',
          category: 'PROFANITY',
        }),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: 0,
        take: 20,
      });
    });

    it('should trim and ignore empty segments in comma-separated categories', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(0);

      await service.getDetections('user-1', 1, 20, ' PROFANITY , RUDE_DISRESPECTFUL,');
      expect(mockPrismaService.detection.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          category: { in: ['PROFANITY', 'RUDE_DISRESPECTFUL'] },
        }),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: 0,
        take: 20,
      });

      await service.getDetections('user-1', 1, 20, 'PROFANITY,');
      expect(mockPrismaService.detection.findMany).toHaveBeenLastCalledWith({
        where: expect.objectContaining({
          category: 'PROFANITY',
        }),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: 0,
        take: 20,
      });
    });

    it('should not add a category filter when the category param has no valid values', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(0);

      await service.getDetections('user-1', 1, 20, ' , ');

      expect(mockPrismaService.detection.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: 0,
        take: 20,
      });
    });

    it('should handle pagination correctly', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(50);

      const result = await service.getDetections('user-1', 2, 20);

      expect(result.page).toBe(2);
      expect(result.limit).toBe(20);
      expect(result.totalPages).toBe(3);
      expect(mockPrismaService.detection.findMany).toHaveBeenCalledWith({
        where: expect.any(Object),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: 20,
        take: 20,
      });
    });

    it('should include message details in response', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([mockDetection]);
      mockPrismaService.detection.count.mockResolvedValue(1);

      const result = await service.getDetections('user-1', 1, 20);

      expect(result.data[0].Message).toBeDefined();
      expect(result.data[0].Message.chatId).toBe('chat-1');
    });

    it('should order by createdAt descending', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(0);

      await service.getDetections('user-1', 1, 20);

      expect(mockPrismaService.detection.findMany).toHaveBeenCalledWith({
        where: expect.any(Object),
        include: expect.any(Object),
        orderBy: { createdAt: 'desc' },
        skip: expect.any(Number),
        take: expect.any(Number),
      });
    });
  });

  describe('getDetectionById', () => {
    it('should return detection by ID for a user', async () => {
      mockPrismaService.detection.findFirst.mockResolvedValue(mockDetection);

      const result = await service.getDetectionById('user-1', 'detection-1');

      expect(result).toEqual(mockDetection);
      expect(mockPrismaService.detection.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'detection-1',
          userId: 'user-1',
        },
        include: {
          Message: true,
        },
      });
    });

    it('should return null when detection not found', async () => {
      mockPrismaService.detection.findFirst.mockResolvedValue(null);

      const result = await service.getDetectionById('user-1', 'non-existent');

      expect(result).toBeNull();
    });

    it('should not return detection from other users', async () => {
      mockPrismaService.detection.findFirst.mockResolvedValue(null);

      const result = await service.getDetectionById('user-2', 'detection-1');

      expect(result).toBeNull();
      expect(mockPrismaService.detection.findFirst).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: 'user-2',
        }),
        include: expect.any(Object),
      });
    });
  });

  describe('updateFeedback', () => {
    it('should update userFeedback to CORRECT', async () => {
      mockPrismaService.detection.findFirst.mockResolvedValue(mockDetection);
      const updatedDetection = { ...mockDetection, userFeedback: 'CORRECT' };
      mockPrismaService.detection.update.mockResolvedValue(updatedDetection);

      const result = await service.updateFeedback('user-1', 'detection-1', 'CORRECT');

      expect(result).toEqual(updatedDetection);
      expect(mockPrismaService.detection.findFirst).toHaveBeenCalledWith({
        where: { id: 'detection-1', userId: 'user-1' },
      });
      expect(mockPrismaService.detection.update).toHaveBeenCalledWith({
        where: { id: 'detection-1' },
        data: { userFeedback: 'CORRECT' },
        include: { Message: true },
      });
    });

    it('should update userFeedback to FALSE_POSITIVE', async () => {
      mockPrismaService.detection.findFirst.mockResolvedValue(mockDetection);
      const updatedDetection = { ...mockDetection, userFeedback: 'FALSE_POSITIVE' };
      mockPrismaService.detection.update.mockResolvedValue(updatedDetection);

      const result = await service.updateFeedback('user-1', 'detection-1', 'FALSE_POSITIVE');

      expect(result.userFeedback).toBe('FALSE_POSITIVE');
    });

    it('should reject invalid feedback values', async () => {
      await expect(service.updateFeedback('user-1', 'detection-1', 'MAYBE')).rejects.toThrow(
        /Invalid feedback value/,
      );
      expect(mockPrismaService.detection.findFirst).not.toHaveBeenCalled();
      expect(mockPrismaService.detection.update).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when detection does not exist', async () => {
      mockPrismaService.detection.findFirst.mockResolvedValue(null);

      await expect(service.updateFeedback('user-1', 'detection-1', 'CORRECT')).rejects.toThrow(
        /Detection not found/,
      );
      expect(mockPrismaService.detection.update).not.toHaveBeenCalled();
    });

    it('should not update detections from other users', async () => {
      mockPrismaService.detection.findFirst.mockResolvedValue(null);

      await expect(service.updateFeedback('user-2', 'detection-1', 'CORRECT')).rejects.toThrow(
        /Detection not found/,
      );
      expect(mockPrismaService.detection.update).not.toHaveBeenCalled();
    });
  });

  describe('getAnalytics', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2024-02-15'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should return analytics data for a user', async () => {
      mockPrismaService.detection.groupBy
        .mockResolvedValueOnce([
          { category: 'SEXUAL_CONTENT', _count: 5, _avg: { confidence: 85 } },
          { category: 'HARASSMENT', _count: 3, _avg: { confidence: 75 } },
        ])
        .mockResolvedValueOnce([]);

      mockPrismaService.$queryRaw.mockResolvedValue([
        { date: '2024-01-20', count: BigInt(5), avg_confidence: 80 },
        { date: '2024-01-21', count: BigInt(3), avg_confidence: 75 },
      ]);

      mockPrismaService.detection.aggregate.mockResolvedValue({
        _avg: { confidence: 80 },
      });

      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date('2024-01-01') },
      });

      const result = await service.getAnalytics('user-1');

      expect(result).toHaveProperty('detectionsByCategory');
      expect(result).toHaveProperty('detectionTrend');
      expect(result).toHaveProperty('averageConfidence');
      expect(result).toHaveProperty('feedbackStats');
      expect(result).toHaveProperty('daysTracked');
      expect(result.averageConfidence).toBe(80);
    });

    it('should filter by account ID when provided', async () => {
      mockPrismaService.detection.groupBy.mockResolvedValue([]);
      mockPrismaService.$queryRaw.mockResolvedValue([]);
      mockPrismaService.detection.aggregate.mockResolvedValue({ _avg: { confidence: 0 } });
      mockPrismaService.message.aggregate.mockResolvedValue({ _min: { timestamp: null } });

      await service.getAnalytics('user-1', 'account-1');

      // Verify $queryRaw was called (it's a template literal, so we can't easily check the exact structure)
      expect(mockPrismaService.$queryRaw).toHaveBeenCalled();
      const callArgs = mockPrismaService.$queryRaw.mock.calls[0];
      // First arg is the SQL strings array
      const sqlQuery = callArgs[0].join('');
      expect(sqlQuery).toContain('accountId');
    });

    it('should calculate days tracked correctly', async () => {
      mockPrismaService.detection.groupBy.mockResolvedValue([]);
      mockPrismaService.$queryRaw.mockResolvedValue([]);
      mockPrismaService.detection.aggregate.mockResolvedValue({ _avg: { confidence: 0 } });
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date('2024-01-01') },
      });

      const result = await service.getAnalytics('user-1');

      expect(result.daysTracked).toBeGreaterThan(0);
    });

    it('should format detectionsByCategory correctly', async () => {
      mockPrismaService.detection.groupBy
        .mockResolvedValueOnce([
          { category: 'SEXUAL_CONTENT', _count: 10, _avg: { confidence: 85.5 } },
        ])
        .mockResolvedValueOnce([]);

      mockPrismaService.$queryRaw.mockResolvedValue([]);
      mockPrismaService.detection.aggregate.mockResolvedValue({ _avg: { confidence: 0 } });
      mockPrismaService.message.aggregate.mockResolvedValue({ _min: { timestamp: null } });

      const result = await service.getAnalytics('user-1');

      expect(result.detectionsByCategory).toEqual([
        {
          category: 'SEXUAL_CONTENT',
          count: 10,
          averageConfidence: 86,
        },
      ]);
    });

    it('should fill detection trend gaps with zeros', async () => {
      mockPrismaService.detection.groupBy.mockResolvedValue([]);
      mockPrismaService.$queryRaw.mockResolvedValue([
        { date: '2024-01-16', count: BigInt(5), avg_confidence: 80 },
      ]);
      mockPrismaService.detection.aggregate.mockResolvedValue({ _avg: { confidence: 0 } });
      mockPrismaService.message.aggregate.mockResolvedValue({ _min: { timestamp: null } });

      const result = await service.getAnalytics('user-1');

      expect(result.detectionTrend.length).toBeGreaterThan(1);
      const firstDay = result.detectionTrend[0];
      expect(firstDay).toHaveProperty('date');
      expect(firstDay).toHaveProperty('count');
      expect(firstDay).toHaveProperty('avgConfidence');
    });

    it('should aggregate user feedback stats', async () => {
      mockPrismaService.detection.groupBy
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { userFeedback: 'correct', _count: 8 },
          { userFeedback: 'incorrect', _count: 2 },
        ]);

      mockPrismaService.$queryRaw.mockResolvedValue([]);
      mockPrismaService.detection.aggregate.mockResolvedValue({ _avg: { confidence: 0 } });
      mockPrismaService.message.aggregate.mockResolvedValue({ _min: { timestamp: null } });

      const result = await service.getAnalytics('user-1');

      expect(result.feedbackStats).toEqual({
        correct: 8,
        incorrect: 2,
      });
    });

    it('should handle timeout for long-running queries', async () => {
      jest.useRealTimers();
      mockPrismaService.detection.groupBy.mockImplementation(
        () => new Promise((resolve) => setTimeout(resolve, 30000)),
      );

      await expect(service.getAnalytics('user-1')).rejects.toThrow(/timeout/);
    });
  });

  describe('multi-user isolation', () => {
    it('should not return detections from other users', async () => {
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.detection.count.mockResolvedValue(0);

      await service.getDetections('user-1', 1, 20);
      await service.getDetections('user-2', 1, 20);

      expect(mockPrismaService.detection.findMany).toHaveBeenNthCalledWith(1, {
        where: expect.objectContaining({ userId: 'user-1' }),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: expect.any(Number),
        take: expect.any(Number),
      });

      expect(mockPrismaService.detection.findMany).toHaveBeenNthCalledWith(2, {
        where: expect.objectContaining({ userId: 'user-2' }),
        include: expect.any(Object),
        orderBy: expect.any(Object),
        skip: expect.any(Number),
        take: expect.any(Number),
      });
    });
  });
});
