import { Test, TestingModule } from '@nestjs/testing';
import { TimelineService } from './timeline.service';
import { PrismaService } from '../../database/prisma.service';

describe('TimelineService', () => {
  let service: TimelineService;
  let prismaService: PrismaService;

  const mockSnapshot = {
    id: 'snapshot-1',
    accountId: 'account-1',
    chatId: 'chat-123',
    contactJid: '1234567890@s.whatsapp.net',
    contactName: 'John Doe',
    date: new Date('2024-01-15'),
    messageCount: 25,
    detectionCount: 2,
    avgConfidence: 75.5,
    riskScore: 35.5,
    sentiment: 0.6,
    topics: JSON.stringify(['Work', 'Family']),
    patterns: JSON.stringify(['GROOMING']),
    createdAt: new Date(),
  };

  const mockAnomaly = {
    id: 'anomaly-1',
    accountId: 'account-1',
    chatId: 'chat-123',
    contactJid: '1234567890@s.whatsapp.net',
    contactName: 'John Doe',
    detectedAt: new Date('2024-01-15'),
    anomalyType: 'MESSAGE_SPIKE',
    severity: 7,
    description: 'Unusual spike in messages',
    evidenceIds: JSON.stringify(['msg-1', 'msg-2']),
    status: 'active',
    acknowledgedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPrismaService = {
    timelineSnapshot: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
      create: jest.fn(),
    },
    timelineAnomaly: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    message: {
      groupBy: jest.fn(),
      count: jest.fn(),
      aggregate: jest.fn(),
      findFirst: jest.fn(),
    },
    detection: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    chatInsights: {
      findUnique: jest.fn(),
    },
    behavioralAlert: {
      findMany: jest.fn(),
    },
    whatsAppAccount: {
      findMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TimelineService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<TimelineService>(TimelineService);
    prismaService = module.get<PrismaService>(PrismaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getTimelineData', () => {
    it('should return timeline data for a chat', async () => {
      const snapshots = [
        mockSnapshot,
        { ...mockSnapshot, id: 'snapshot-2', date: new Date('2024-01-16'), riskScore: 40 },
      ];
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue(snapshots);
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date('2024-01-01') },
        _max: { timestamp: new Date('2024-01-16') },
        _count: 100,
      });
      mockPrismaService.detection.count.mockResolvedValue(5);

      const result = await service.getTimelineData('account-1', 'chat-123', '30d');

      expect(result.chatId).toBe('chat-123');
      expect(result.contactJid).toBe('1234567890@s.whatsapp.net');
      expect(result.dataPoints).toHaveLength(2);
      expect(result.totalMessages).toBe(100);
      expect(result.totalDetections).toBe(5);
    });

    it('should return empty data points when no snapshots exist', async () => {
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([]);
      mockPrismaService.message.findFirst.mockResolvedValue({
        senderId: '1234567890@s.whatsapp.net',
        senderName: 'John Doe',
      });
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: null },
        _max: { timestamp: null },
        _count: 0,
      });
      mockPrismaService.detection.count.mockResolvedValue(0);

      const result = await service.getTimelineData('account-1', 'chat-123', '30d');

      expect(result.dataPoints).toHaveLength(0);
      expect(result.totalMessages).toBe(0);
    });

    it('should calculate risk trend correctly', async () => {
      const snapshots = [
        { ...mockSnapshot, riskScore: 20 },
        { ...mockSnapshot, id: 'snapshot-2', riskScore: 25 },
        { ...mockSnapshot, id: 'snapshot-3', riskScore: 40 },
        { ...mockSnapshot, id: 'snapshot-4', riskScore: 45 },
      ];
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue(snapshots);
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date() },
        _max: { timestamp: new Date() },
        _count: 50,
      });
      mockPrismaService.detection.count.mockResolvedValue(2);

      const result = await service.getTimelineData('account-1', 'chat-123', '30d');

      expect(result.riskTrend).toBe('increasing');
      expect(result.riskChange).toBeGreaterThan(0);
    });

    it('should handle different time ranges', async () => {
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([mockSnapshot]);
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date() },
        _max: { timestamp: new Date() },
        _count: 10,
      });
      mockPrismaService.detection.count.mockResolvedValue(1);

      await service.getTimelineData('account-1', 'chat-123', '7d');
      await service.getTimelineData('account-1', 'chat-123', '90d');
      await service.getTimelineData('account-1', 'chat-123', 'all');

      expect(mockPrismaService.timelineSnapshot.findMany).toHaveBeenCalledTimes(3);
    });
  });

  describe('getRiskProgression', () => {
    it('should return risk progression data', async () => {
      const snapshots = [
        mockSnapshot,
        { ...mockSnapshot, id: 'snapshot-2', date: new Date('2024-01-16'), riskScore: 40 },
      ];
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue(snapshots);
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([
        { createdAt: new Date('2024-01-15') },
      ]);

      const result = await service.getRiskProgression('account-1', 'chat-123', '30d');

      expect(result).toHaveLength(2);
      expect(result[0].riskScore).toBe(35.5);
      expect(result[0].hasAlert).toBe(true);
      expect(result[1].hasDetection).toBe(true);
    });

    it('should mark days with alerts correctly', async () => {
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([mockSnapshot]);
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([
        { createdAt: new Date('2024-01-15') },
      ]);

      const result = await service.getRiskProgression('account-1', 'chat-123', '30d');

      expect(result[0].hasAlert).toBe(true);
    });

    it('should mark days with detections correctly', async () => {
      const snapshotWithDetection = { ...mockSnapshot, detectionCount: 3 };
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([snapshotWithDetection]);
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      const result = await service.getRiskProgression('account-1', 'chat-123', '30d');

      expect(result[0].hasDetection).toBe(true);
    });
  });

  describe('compareContacts', () => {
    it('should compare multiple contacts', async () => {
      const snapshotsChat1 = [
        { ...mockSnapshot, riskScore: 30 },
        { ...mockSnapshot, id: 'snapshot-2', riskScore: 40 },
      ];
      const snapshotsChat2 = [
        { ...mockSnapshot, chatId: 'chat-456', contactName: 'Jane Doe', riskScore: 20 },
      ];

      mockPrismaService.timelineSnapshot.findMany
        .mockResolvedValueOnce(snapshotsChat1)
        .mockResolvedValueOnce(snapshotsChat2);

      const result = await service.compareContacts('account-1', ['chat-123', 'chat-456']);

      expect(result).toHaveLength(2);
      expect(result[0].avgRiskScore).toBeGreaterThan(result[1].avgRiskScore);
    });

    it('should skip chats with no snapshots', async () => {
      mockPrismaService.timelineSnapshot.findMany
        .mockResolvedValueOnce([mockSnapshot])
        .mockResolvedValueOnce([]);

      const result = await service.compareContacts('account-1', ['chat-123', 'chat-456']);

      expect(result).toHaveLength(1);
      expect(result[0].chatId).toBe('chat-123');
    });

    it('should calculate detection rate correctly', async () => {
      const snapshotsWithDetections = [
        { ...mockSnapshot, messageCount: 100, detectionCount: 10 },
      ];
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue(snapshotsWithDetections);

      const result = await service.compareContacts('account-1', ['chat-123']);

      expect(result[0].detectionRate).toBe(10);
    });

    it('should determine sentiment trend correctly', async () => {
      const positiveSnapshots = [
        { ...mockSnapshot, sentiment: 0.8 },
        { ...mockSnapshot, id: 'snapshot-2', sentiment: 0.7 },
      ];
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue(positiveSnapshots);

      const result = await service.compareContacts('account-1', ['chat-123']);

      expect(result[0].sentimentTrend).toBe('positive');
    });
  });

  describe('getTopRiskContacts', () => {
    it('should return top risk contacts sorted by change', async () => {
      mockPrismaService.$queryRaw.mockResolvedValue([
        { chatId: 'chat-1', contactName: 'John', riskScore: 50 },
        { chatId: 'chat-2', contactName: 'Jane', riskScore: 30 },
      ]);
      mockPrismaService.timelineSnapshot.findMany
        .mockResolvedValueOnce([
          { riskScore: 30, date: new Date('2026-03-12') },
          { riskScore: 50, date: new Date('2026-03-13') },
        ])
        .mockResolvedValueOnce([
          { riskScore: 35, date: new Date('2026-03-12') },
          { riskScore: 30, date: new Date('2026-03-13') },
        ]);

      const result = await service.getTopRiskContacts('account-1', 5);

      expect(result.length).toBeGreaterThan(0);
      expect(result[0]).toHaveProperty('chatId');
      expect(result[0]).toHaveProperty('currentRiskScore');
      expect(result[0]).toHaveProperty('trend');
    });

    it('should respect the limit parameter', async () => {
      mockPrismaService.$queryRaw.mockResolvedValue([
        { chatId: 'chat-1', contactName: 'John', riskScore: 50 },
      ]);
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([{ riskScore: 50, date: new Date('2026-03-13') }]);

      const result = await service.getTopRiskContacts('account-1', 1);

      expect(result.length).toBeLessThanOrEqual(1);
    });
  });

  describe('getAnomalies', () => {
    it('should return all anomalies for an account', async () => {
      mockPrismaService.timelineAnomaly.findMany.mockResolvedValue([mockAnomaly]);

      const result = await service.getAnomalies('account-1');

      expect(result).toHaveLength(1);
      expect(result[0].anomalyType).toBe('MESSAGE_SPIKE');
    });

    it('should filter anomalies by chatId when provided', async () => {
      mockPrismaService.timelineAnomaly.findMany.mockResolvedValue([mockAnomaly]);

      await service.getAnomalies('account-1', 'chat-123');

      expect(mockPrismaService.timelineAnomaly.findMany).toHaveBeenCalledWith({
        where: { accountId: 'account-1', chatId: 'chat-123' },
        orderBy: { detectedAt: 'desc' },
      });
    });

    it('should parse evidenceIds correctly', async () => {
      mockPrismaService.timelineAnomaly.findMany.mockResolvedValue([mockAnomaly]);

      const result = await service.getAnomalies('account-1');

      expect(result[0].evidenceIds).toEqual(['msg-1', 'msg-2']);
    });
  });

  describe('updateAnomalyStatus', () => {
    it('should update anomaly status to acknowledged', async () => {
      mockPrismaService.timelineAnomaly.findFirst.mockResolvedValue(mockAnomaly);
      mockPrismaService.timelineAnomaly.update.mockResolvedValue({
        ...mockAnomaly,
        status: 'acknowledged',
        acknowledgedAt: new Date(),
      });

      const result = await service.updateAnomalyStatus('anomaly-1', 'account-1', 'acknowledged');

      expect(result?.status).toBe('acknowledged');
      expect(result?.acknowledgedAt).toBeDefined();
    });

    it('should return null when anomaly not found', async () => {
      mockPrismaService.timelineAnomaly.findFirst.mockResolvedValue(null);

      const result = await service.updateAnomalyStatus('non-existent', 'account-1', 'acknowledged');

      expect(result).toBeNull();
    });

    it('should not update when account does not match', async () => {
      mockPrismaService.timelineAnomaly.findFirst.mockResolvedValue(null);

      const result = await service.updateAnomalyStatus('anomaly-1', 'wrong-account', 'acknowledged');

      expect(result).toBeNull();
      expect(mockPrismaService.timelineAnomaly.update).not.toHaveBeenCalled();
    });
  });

  describe('generateSnapshots', () => {
    it('should generate snapshots for all chats', async () => {
      mockPrismaService.message.groupBy.mockResolvedValue([
        { chatId: 'chat-1', senderId: 'sender-1', senderName: 'John', _count: 10 },
        { chatId: 'chat-2', senderId: 'sender-2', senderName: 'Jane', _count: 5 },
      ]);
      mockPrismaService.message.count.mockResolvedValue(10);
      mockPrismaService.detection.findMany.mockResolvedValue([]);
      mockPrismaService.chatInsights.findUnique.mockResolvedValue(null);
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);
      mockPrismaService.timelineSnapshot.findUnique.mockResolvedValue(null);
      mockPrismaService.timelineSnapshot.upsert.mockResolvedValue(mockSnapshot);

      const result = await service.generateSnapshots('account-1');

      expect(result.generated).toBeGreaterThanOrEqual(0);
    });

    it('should handle errors for individual chats without failing', async () => {
      mockPrismaService.message.groupBy.mockResolvedValue([
        { chatId: 'chat-1', senderId: 'sender-1', senderName: 'John', _count: 10 },
      ]);
      mockPrismaService.message.count.mockRejectedValue(new Error('DB error'));

      const result = await service.generateSnapshots('account-1');

      expect(result).toBeDefined();
    });
  });

  describe('edge cases', () => {
    it('should handle empty topics array', async () => {
      const snapshotWithEmptyTopics = { ...mockSnapshot, topics: '[]' };
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([snapshotWithEmptyTopics]);
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date() },
        _max: { timestamp: new Date() },
        _count: 10,
      });
      mockPrismaService.detection.count.mockResolvedValue(1);

      const result = await service.getTimelineData('account-1', 'chat-123', '30d');

      expect(result.dataPoints[0].topics).toEqual([]);
    });

    it('should handle null sentiment', async () => {
      const snapshotWithNullSentiment = { ...mockSnapshot, sentiment: null };
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([snapshotWithNullSentiment]);
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      const result = await service.getRiskProgression('account-1', 'chat-123', '30d');

      expect(result[0].sentiment).toBeNull();
    });

    it('should handle malformed JSON in topics gracefully', async () => {
      const snapshotWithBadJson = { ...mockSnapshot, topics: 'not-valid-json' };
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([snapshotWithBadJson]);
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date() },
        _max: { timestamp: new Date() },
        _count: 10,
      });
      mockPrismaService.detection.count.mockResolvedValue(1);

      const result = await service.getTimelineData('account-1', 'chat-123', '30d');

      expect(result.dataPoints[0].topics).toEqual([]);
    });

    it('should handle very high risk scores', async () => {
      const highRiskSnapshot = { ...mockSnapshot, riskScore: 99.9 };
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([highRiskSnapshot]);
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date() },
        _max: { timestamp: new Date() },
        _count: 10,
      });
      mockPrismaService.detection.count.mockResolvedValue(1);

      const result = await service.getTimelineData('account-1', 'chat-123', '30d');

      expect(result.currentRiskScore).toBe(99.9);
    });

    it('should handle special characters in chatId', async () => {
      const specialChatId = 'group@123_special-chat!';
      mockPrismaService.timelineSnapshot.findMany.mockResolvedValue([
        { ...mockSnapshot, chatId: specialChatId },
      ]);
      mockPrismaService.message.aggregate.mockResolvedValue({
        _min: { timestamp: new Date() },
        _max: { timestamp: new Date() },
        _count: 10,
      });
      mockPrismaService.detection.count.mockResolvedValue(1);

      const result = await service.getTimelineData('account-1', specialChatId, '30d');

      expect(result.chatId).toBe(specialChatId);
    });
  });
});
