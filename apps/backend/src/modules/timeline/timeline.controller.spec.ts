import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { TimelineController } from './timeline.controller';
import { TimelineService } from './timeline.service';
import { WhatsAppAccountService } from '../accounts/account.service';
import { JwtAuthGuard } from '../../auth/jwt.guard';

describe('TimelineController', () => {
  let controller: TimelineController;
  let timelineService: TimelineService;

  const mockUser = {
    userId: 'user-123',
    username: 'testuser',
  };

  const mockAccountId = 'account-123';

  const mockTimelineData = {
    chatId: 'chat-123',
    contactJid: '1234567890@s.whatsapp.net',
    contactName: 'John Doe',
    dataPoints: [
      {
        date: '2024-01-15',
        messageCount: 25,
        detectionCount: 2,
        avgConfidence: 75.5,
        riskScore: 35.5,
        sentiment: 0.6,
        topics: ['Work', 'Family'],
        patterns: ['GROOMING'],
      },
    ],
    currentRiskScore: 35.5,
    riskTrend: 'stable' as const,
    riskChange: 0,
    totalMessages: 100,
    totalDetections: 5,
    firstMessageDate: '2024-01-01',
    lastMessageDate: '2024-01-15',
  };

  const mockRiskProgression = [
    {
      date: '2024-01-15',
      riskScore: 35.5,
      sentiment: 0.6,
      hasAlert: false,
      hasDetection: true,
    },
  ];

  const mockAnomaly = {
    id: 'anomaly-1',
    accountId: 'account-123',
    chatId: 'chat-123',
    contactJid: '1234567890@s.whatsapp.net',
    contactName: 'John Doe',
    detectedAt: new Date('2024-01-15'),
    anomalyType: 'MESSAGE_SPIKE',
    severity: 7,
    description: 'Unusual spike in messages',
    evidenceIds: ['msg-1', 'msg-2'],
    status: 'active' as const,
    acknowledgedAt: null,
  };

  const mockTopRiskContact = {
    chatId: 'chat-123',
    contactName: 'John Doe',
    currentRiskScore: 50,
    riskChange: 10,
    trend: 'increasing' as const,
  };

  const mockComparisonData = {
    chatId: 'chat-123',
    contactName: 'John Doe',
    avgRiskScore: 35.5,
    detectionRate: 8,
    sentimentTrend: 'positive' as const,
    totalMessages: 100,
    totalDetections: 8,
  };

  const mockTimelineService = {
    getTimelineData: jest.fn(),
    getRiskProgression: jest.fn(),
    getAnomalies: jest.fn(),
    compareContacts: jest.fn(),
    getTopRiskContacts: jest.fn(),
    updateAnomalyStatus: jest.fn(),
    generateSnapshots: jest.fn(),
  };

  const mockAccountService = {
    validateOwnership: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TimelineController],
      providers: [
        {
          provide: TimelineService,
          useValue: mockTimelineService,
        },
        {
          provide: WhatsAppAccountService,
          useValue: mockAccountService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: (_ctx: ExecutionContext) => true })
      .compile();

    controller = module.get<TimelineController>(TimelineController);
    timelineService = module.get<TimelineService>(TimelineService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getTimelineData', () => {
    it('should return timeline data for a chat', async () => {
      mockTimelineService.getTimelineData.mockResolvedValue(mockTimelineData);

      const result = await controller.getTimelineData(mockUser, mockAccountId, 'chat-123', '30d');

      expect(result).toEqual(mockTimelineData);
      expect(timelineService.getTimelineData).toHaveBeenCalledWith(mockAccountId, 'chat-123', '30d');
    });

    it('should use default range when not provided', async () => {
      mockTimelineService.getTimelineData.mockResolvedValue(mockTimelineData);

      await controller.getTimelineData(mockUser, mockAccountId, 'chat-123');

      expect(timelineService.getTimelineData).toHaveBeenCalledWith(mockAccountId, 'chat-123', '30d');
    });

    it('should validate range parameter', async () => {
      mockTimelineService.getTimelineData.mockResolvedValue(mockTimelineData);

      await controller.getTimelineData(mockUser, mockAccountId, 'chat-123', '7d');
      await controller.getTimelineData(mockUser, mockAccountId, 'chat-123', '90d');
      await controller.getTimelineData(mockUser, mockAccountId, 'chat-123', 'all');

      expect(timelineService.getTimelineData).toHaveBeenCalledTimes(3);
    });

    it('should handle invalid range by defaulting to 30d', async () => {
      mockTimelineService.getTimelineData.mockResolvedValue(mockTimelineData);

      await controller.getTimelineData(mockUser, mockAccountId, 'chat-123', 'invalid');

      expect(timelineService.getTimelineData).toHaveBeenCalledWith(mockAccountId, 'chat-123', '30d');
    });
  });

  describe('getRiskProgression', () => {
    it('should return risk progression data', async () => {
      mockTimelineService.getRiskProgression.mockResolvedValue(mockRiskProgression);

      const result = await controller.getRiskProgression(mockUser, mockAccountId, 'chat-123', '30d');

      expect(result).toEqual(mockRiskProgression);
      expect(timelineService.getRiskProgression).toHaveBeenCalledWith(mockAccountId, 'chat-123', '30d');
    });

    it('should use default range when not provided', async () => {
      mockTimelineService.getRiskProgression.mockResolvedValue(mockRiskProgression);

      await controller.getRiskProgression(mockUser, mockAccountId, 'chat-123');

      expect(timelineService.getRiskProgression).toHaveBeenCalledWith(mockAccountId, 'chat-123', '30d');
    });
  });

  describe('getChatAnomalies', () => {
    it('should return anomalies for a specific chat', async () => {
      mockTimelineService.getAnomalies.mockResolvedValue([mockAnomaly]);

      const result = await controller.getChatAnomalies(mockUser, mockAccountId, 'chat-123');

      expect(result).toHaveLength(1);
      expect(timelineService.getAnomalies).toHaveBeenCalledWith(mockAccountId, 'chat-123');
    });
  });

  describe('getAllAnomalies', () => {
    it('should return all anomalies for the account', async () => {
      mockTimelineService.getAnomalies.mockResolvedValue([mockAnomaly]);

      const result = await controller.getAllAnomalies(mockUser, mockAccountId);

      expect(result).toHaveLength(1);
      expect(timelineService.getAnomalies).toHaveBeenCalledWith(mockAccountId);
    });
  });

  describe('compareContacts', () => {
    it('should compare multiple contacts', async () => {
      mockTimelineService.compareContacts.mockResolvedValue([mockComparisonData]);

      const result = await controller.compareContacts(mockUser, mockAccountId, ['chat-123', 'chat-456']);

      expect(result).toHaveLength(1);
      expect(timelineService.compareContacts).toHaveBeenCalledWith(mockAccountId, ['chat-123', 'chat-456']);
    });

    it('should throw BadRequestException when chatIds is empty', async () => {
      await expect(
        controller.compareContacts(mockUser, mockAccountId, []),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when chatIds is null', async () => {
      await expect(
        controller.compareContacts(mockUser, mockAccountId, null as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when more than 4 contacts', async () => {
      await expect(
        controller.compareContacts(mockUser, mockAccountId, ['1', '2', '3', '4', '5']),
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow up to 4 contacts', async () => {
      mockTimelineService.compareContacts.mockResolvedValue([]);

      await controller.compareContacts(mockUser, mockAccountId, ['1', '2', '3', '4']);

      expect(timelineService.compareContacts).toHaveBeenCalled();
    });
  });

  describe('getTopRiskContacts', () => {
    it('should return top risk contacts', async () => {
      mockTimelineService.getTopRiskContacts.mockResolvedValue([mockTopRiskContact]);

      const result = await controller.getTopRiskContacts(mockUser, mockAccountId);

      expect(result).toHaveLength(1);
      expect(timelineService.getTopRiskContacts).toHaveBeenCalledWith(mockAccountId, 5);
    });

    it('should use custom limit when provided', async () => {
      mockTimelineService.getTopRiskContacts.mockResolvedValue([mockTopRiskContact]);

      await controller.getTopRiskContacts(mockUser, mockAccountId, '3');

      expect(timelineService.getTopRiskContacts).toHaveBeenCalledWith(mockAccountId, 3);
    });

    it('should throw BadRequestException for invalid limit', async () => {
      await expect(
        controller.getTopRiskContacts(mockUser, mockAccountId, '0'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        controller.getTopRiskContacts(mockUser, mockAccountId, '11'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        controller.getTopRiskContacts(mockUser, mockAccountId, 'invalid'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow limit between 1 and 10', async () => {
      mockTimelineService.getTopRiskContacts.mockResolvedValue([]);

      await controller.getTopRiskContacts(mockUser, mockAccountId, '1');
      await controller.getTopRiskContacts(mockUser, mockAccountId, '10');

      expect(timelineService.getTopRiskContacts).toHaveBeenCalledTimes(2);
    });
  });

  describe('updateAnomalyStatus', () => {
    it('should update anomaly status to acknowledged', async () => {
      const updatedAnomaly = { ...mockAnomaly, status: 'acknowledged' as const };
      mockTimelineService.updateAnomalyStatus.mockResolvedValue(updatedAnomaly);

      const result = await controller.updateAnomalyStatus(
        mockUser,
        mockAccountId,
        'anomaly-1',
        'acknowledged',
      );

      expect(result.status).toBe('acknowledged');
      expect(timelineService.updateAnomalyStatus).toHaveBeenCalledWith(
        'anomaly-1',
        mockAccountId,
        'acknowledged',
      );
    });

    it('should throw BadRequestException for invalid status', async () => {
      await expect(
        controller.updateAnomalyStatus(mockUser, mockAccountId, 'anomaly-1', 'invalid'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        controller.updateAnomalyStatus(mockUser, mockAccountId, 'anomaly-1', ''),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException when anomaly not found', async () => {
      mockTimelineService.updateAnomalyStatus.mockResolvedValue(null);

      await expect(
        controller.updateAnomalyStatus(mockUser, mockAccountId, 'non-existent', 'acknowledged'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('refreshSnapshots', () => {
    it('should trigger snapshot generation', async () => {
      mockTimelineService.generateSnapshots.mockResolvedValue({ generated: 5, updated: 3 });

      const result = await controller.refreshSnapshots(mockUser, mockAccountId);

      expect(result.message).toBe('Snapshot generation completed');
      expect(result.generated).toBe(5);
      expect(result.updated).toBe(3);
      expect(timelineService.generateSnapshots).toHaveBeenCalledWith(mockAccountId);
    });
  });

  describe('edge cases', () => {
    it('should handle URL-encoded chatId', async () => {
      mockTimelineService.getTimelineData.mockResolvedValue(mockTimelineData);

      await controller.getTimelineData(mockUser, mockAccountId, 'chat%40123');

      expect(timelineService.getTimelineData).toHaveBeenCalledWith(
        mockAccountId,
        'chat%40123',
        '30d',
      );
    });

    it('should handle concurrent requests', async () => {
      mockTimelineService.getTimelineData.mockResolvedValue(mockTimelineData);

      const results = await Promise.all([
        controller.getTimelineData(mockUser, mockAccountId, 'chat-1'),
        controller.getTimelineData(mockUser, mockAccountId, 'chat-2'),
        controller.getTimelineData(mockUser, mockAccountId, 'chat-3'),
      ]);

      expect(results).toHaveLength(3);
      expect(timelineService.getTimelineData).toHaveBeenCalledTimes(3);
    });

    it('should handle empty timeline data', async () => {
      const emptyData = { ...mockTimelineData, dataPoints: [] };
      mockTimelineService.getTimelineData.mockResolvedValue(emptyData);

      const result = await controller.getTimelineData(mockUser, mockAccountId, 'chat-123');

      expect(result.dataPoints).toHaveLength(0);
    });
  });
});
