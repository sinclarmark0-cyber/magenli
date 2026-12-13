import { Test, TestingModule } from '@nestjs/testing';
import { BehavioralAlertsService } from './behavioral-alerts.service';
import { PrismaService } from '../../database/prisma.service';

describe('BehavioralAlertsService', () => {
  let service: BehavioralAlertsService;
  let prismaService: PrismaService;

  const mockAlert = {
    id: 'alert-1',
    accountId: 'account-1',
    chatId: 'chat-1',
    contactJid: '1234567890@s.whatsapp.net',
    contactName: 'John Doe',
    pattern: 'GROOMING',
    severity: 8,
    riskLevel: 'high',
    status: 'active',
    description: 'Suspicious grooming behavior detected',
    evidence: JSON.stringify(['msg-1', 'msg-2', 'msg-3']),
    acknowledgedAt: null,
    createdAt: new Date('2024-01-15'),
    updatedAt: new Date('2024-01-15'),
  };

  const mockPrismaService = {
    behavioralAlert: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BehavioralAlertsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<BehavioralAlertsService>(BehavioralAlertsService);
    prismaService = module.get<PrismaService>(PrismaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('findAllByAccount', () => {
    it('should return all alerts for an account', async () => {
      const alerts = [mockAlert];
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue(alerts);

      const result = await service.findAllByAccount('account-1');

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('alert-1');
      expect(result[0].evidence).toEqual(['msg-1', 'msg-2', 'msg-3']);
    });

    it('should filter by status', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      await service.findAllByAccount('account-1', { status: 'active' });

      expect(mockPrismaService.behavioralAlert.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          accountId: 'account-1',
          status: 'active',
        }),
        orderBy: expect.any(Array),
      });
    });

    it('should filter by pattern', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      await service.findAllByAccount('account-1', { pattern: 'GROOMING' });

      expect(mockPrismaService.behavioralAlert.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          accountId: 'account-1',
          pattern: 'GROOMING',
        }),
        orderBy: expect.any(Array),
      });
    });

    it('should filter by minimum severity', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      await service.findAllByAccount('account-1', { minSeverity: 7 });

      expect(mockPrismaService.behavioralAlert.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          accountId: 'account-1',
          severity: { gte: 7 },
        }),
        orderBy: expect.any(Array),
      });
    });

    it('should order by severity and creation date', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      await service.findAllByAccount('account-1');

      expect(mockPrismaService.behavioralAlert.findMany).toHaveBeenCalledWith({
        where: expect.any(Object),
        orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }],
      });
    });

    it('should parse evidence JSON field', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([mockAlert]);

      const result = await service.findAllByAccount('account-1');

      expect(Array.isArray(result[0].evidence)).toBe(true);
      expect(result[0].evidence).toEqual(['msg-1', 'msg-2', 'msg-3']);
    });

    it('should handle malformed JSON in evidence', async () => {
      const alertWithBadJson = { ...mockAlert, evidence: 'not-valid-json' };
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([alertWithBadJson]);

      const result = await service.findAllByAccount('account-1');

      expect(result[0].evidence).toEqual([]);
    });

    it('should apply multiple filters together', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      await service.findAllByAccount('account-1', {
        status: 'active',
        pattern: 'GROOMING',
        minSeverity: 5,
      });

      expect(mockPrismaService.behavioralAlert.findMany).toHaveBeenCalledWith({
        where: {
          accountId: 'account-1',
          status: 'active',
          pattern: 'GROOMING',
          severity: { gte: 5 },
        },
        orderBy: expect.any(Array),
      });
    });
  });

  describe('findById', () => {
    it('should return alert by ID for a specific account', async () => {
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(mockAlert);

      const result = await service.findById('alert-1', 'account-1');

      expect(result).toBeDefined();
      expect(result?.id).toBe('alert-1');
      expect(result?.evidence).toEqual(['msg-1', 'msg-2', 'msg-3']);
    });

    it('should return null when alert not found', async () => {
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(null);

      const result = await service.findById('non-existent', 'account-1');

      expect(result).toBeNull();
    });

    it('should not return alert from different account', async () => {
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(null);

      await service.findById('alert-1', 'different-account');

      expect(mockPrismaService.behavioralAlert.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'alert-1',
          accountId: 'different-account',
        },
      });
    });

    it('should parse evidence JSON field', async () => {
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(mockAlert);

      const result = await service.findById('alert-1', 'account-1');

      expect(Array.isArray(result?.evidence)).toBe(true);
    });
  });

  describe('updateStatus', () => {
    it('should update alert status', async () => {
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(mockAlert);
      const updated = { ...mockAlert, status: 'acknowledged' };
      mockPrismaService.behavioralAlert.update.mockResolvedValue(updated);

      const result = await service.updateStatus('alert-1', 'account-1', 'acknowledged');

      expect(result?.status).toBe('acknowledged');
      expect(mockPrismaService.behavioralAlert.update).toHaveBeenCalledWith({
        where: { id: 'alert-1' },
        data: expect.objectContaining({
          status: 'acknowledged',
          acknowledgedAt: expect.any(Date),
        }),
      });
    });

    it('should set acknowledgedAt when status is acknowledged', async () => {
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(mockAlert);
      mockPrismaService.behavioralAlert.update.mockResolvedValue(mockAlert);

      await service.updateStatus('alert-1', 'account-1', 'acknowledged');

      const updateCall = mockPrismaService.behavioralAlert.update.mock.calls[0][0];
      expect(updateCall.data.acknowledgedAt).toBeInstanceOf(Date);
    });

    it('should not set acknowledgedAt when already acknowledged', async () => {
      const alreadyAcknowledgedAlert = { ...mockAlert, status: 'acknowledged' };
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(alreadyAcknowledgedAlert);
      mockPrismaService.behavioralAlert.update.mockResolvedValue(alreadyAcknowledgedAlert);

      await service.updateStatus('alert-1', 'account-1', 'acknowledged');

      const updateCall = mockPrismaService.behavioralAlert.update.mock.calls[0][0];
      expect(updateCall.data.acknowledgedAt).toBeUndefined();
    });

    it('should return null when alert not found', async () => {
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(null);

      const result = await service.updateStatus('non-existent', 'account-1', 'acknowledged');

      expect(result).toBeNull();
      expect(mockPrismaService.behavioralAlert.update).not.toHaveBeenCalled();
    });

    it('should throw error for invalid status', async () => {
      await expect(
        service.updateStatus('alert-1', 'account-1', 'invalid-status'),
      ).rejects.toThrow('Invalid status');
    });

    it('should verify account ownership before updating', async () => {
      mockPrismaService.behavioralAlert.findFirst.mockResolvedValue(null);

      await service.updateStatus('alert-1', 'wrong-account', 'acknowledged');

      expect(mockPrismaService.behavioralAlert.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'alert-1',
          accountId: 'wrong-account',
        },
      });
      expect(mockPrismaService.behavioralAlert.update).not.toHaveBeenCalled();
    });
  });

  describe('getSummary', () => {
    it('should return summary of active alerts', async () => {
      const alerts = [
        { ...mockAlert, severity: 9, pattern: 'GROOMING' },
        { ...mockAlert, id: 'alert-2', severity: 6, pattern: 'MANIPULATION' },
        { ...mockAlert, id: 'alert-3', severity: 3, pattern: 'GROOMING' },
      ];
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue(alerts);

      const result = await service.getSummary('account-1');

      expect(result.totalActive).toBe(3);
      expect(result.bySeverity).toEqual({
        high: 1,    // severity >= 7
        medium: 1,  // severity 4-6
        low: 1,     // severity < 4
      });
    });

    it('should group alerts by pattern', async () => {
      const alerts = [
        { ...mockAlert, pattern: 'GROOMING' },
        { ...mockAlert, id: 'alert-2', pattern: 'GROOMING' },
        { ...mockAlert, id: 'alert-3', pattern: 'MANIPULATION' },
      ];
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue(alerts);

      const result = await service.getSummary('account-1');

      expect(result.byPattern).toEqual({
        GROOMING: 2,
        MANIPULATION: 1,
      });
    });

    it('should identify highest severity contact', async () => {
      const alerts = [
        { ...mockAlert, severity: 5, contactName: 'Alice' },
        { ...mockAlert, id: 'alert-2', severity: 9, contactName: 'Bob', pattern: 'ESCALATION' },
        { ...mockAlert, id: 'alert-3', severity: 3, contactName: 'Charlie' },
      ];
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue(alerts);

      const result = await service.getSummary('account-1');

      expect(result.highestSeverityContact).toEqual({
        contactName: 'Bob',
        severity: 9,
        pattern: 'ESCALATION',
      });
    });

    it('should use contactJid when contactName is null', async () => {
      const alert = { ...mockAlert, contactName: null, severity: 8 };
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([alert]);

      const result = await service.getSummary('account-1');

      expect(result.highestSeverityContact?.contactName).toBe('1234567890@s.whatsapp.net');
    });

    it('should return null for highestSeverityContact when no alerts', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      const result = await service.getSummary('account-1');

      expect(result.totalActive).toBe(0);
      expect(result.bySeverity).toEqual({ high: 0, medium: 0, low: 0 });
      expect(result.byPattern).toEqual({});
      expect(result.highestSeverityContact).toBeNull();
    });

    it('should only query active alerts', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      await service.getSummary('account-1');

      expect(mockPrismaService.behavioralAlert.findMany).toHaveBeenCalledWith({
        where: {
          accountId: 'account-1',
          status: 'active',
        },
      });
    });

    it('should categorize severity levels correctly', async () => {
      const alerts = [
        { ...mockAlert, severity: 10 }, // high
        { ...mockAlert, id: 'alert-2', severity: 7 }, // high
        { ...mockAlert, id: 'alert-3', severity: 6 }, // medium
        { ...mockAlert, id: 'alert-4', severity: 4 }, // medium
        { ...mockAlert, id: 'alert-5', severity: 3 }, // low
        { ...mockAlert, id: 'alert-6', severity: 1 }, // low
      ];
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue(alerts);

      const result = await service.getSummary('account-1');

      expect(result.bySeverity).toEqual({
        high: 2,
        medium: 2,
        low: 2,
      });
    });
  });

  describe('multi-account isolation', () => {
    it('should not return alerts from other accounts', async () => {
      mockPrismaService.behavioralAlert.findMany.mockResolvedValue([]);

      await service.findAllByAccount('account-1');
      await service.findAllByAccount('account-2');

      expect(mockPrismaService.behavioralAlert.findMany).toHaveBeenNthCalledWith(1, {
        where: expect.objectContaining({ accountId: 'account-1' }),
        orderBy: expect.any(Array),
      });

      expect(mockPrismaService.behavioralAlert.findMany).toHaveBeenNthCalledWith(2, {
        where: expect.objectContaining({ accountId: 'account-2' }),
        orderBy: expect.any(Array),
      });
    });
  });
});
