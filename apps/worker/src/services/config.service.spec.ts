import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from './config.service';
import { PrismaService } from '../database/prisma.service';
import { getDefaultEnabledCategoriesString } from '../shared/prisma-types';

describe('ConfigService', () => {
  let service: ConfigService;
  let prismaService: PrismaService;

  const mockAccountConfig = {
    id: 'config-1',
    accountId: 'account-1',
    alertRecipient: '',
    alertEmail: null,
    confidenceThreshold: 70,
    enabledCategories: getDefaultEnabledCategoriesString(),
    maxForwardsPerHour: 10,
    contextMessageCount: 20,
    retentionDays: 15,
    forwardVideos: false,
    autoDeleteHarmful: false,
    autoDeleteThreshold: 85,
    notifyOnWhatsappDisconnect: true,
    privacyMode: false,
    excludedContacts: '[]',
    excludedGroups: '[]',
    skipChannels: true,
    enableChatInsights: false,
    chatInsightsSchedule: 'daily',
    maxHistoryMessages: 300,
    enableEmailAlerts: true,
    enablePushAlerts: true,
    enableBehavioralAlerts: false,
    behavioralAlertSchedule: 'weekly',
    behavioralAlertMinMessages: 20,
    language: 'en',
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
  };

  const mockPrismaService = {
    appConfig: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    whatsAppAccount: {
      findUnique: jest.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConfigService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<ConfigService>(ConfigService);
    prismaService = module.get<PrismaService>(PrismaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getConfig', () => {
    it('should return existing configuration', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue(mockAccountConfig);

      const result = await service.getConfig('account-1');

      expect(prismaService.appConfig.findUnique).toHaveBeenCalledWith({
        where: { accountId: 'account-1' },
      });
      expect(result.accountId).toBe('account-1');
      expect(result.alertEmail).toBeNull();
    });

    it('should create default configuration if it does not exist', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue(null);
      mockPrismaService.whatsAppAccount.findUnique.mockResolvedValue({
        User: { email: null },
      });
      mockPrismaService.appConfig.create.mockResolvedValue(mockAccountConfig);

      await service.getConfig('account-1');

      expect(prismaService.whatsAppAccount.findUnique).toHaveBeenCalledWith({
        where: { id: 'account-1' },
        include: { User: { select: { email: true } } },
      });
      expect(prismaService.appConfig.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          Account: { connect: { id: 'account-1' } },
          alertRecipient: '',
          alertEmail: null,
          confidenceThreshold: 70,
        }),
      });
    });

    it('should default alertEmail from account owner email when creating missing config', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue(null);
      mockPrismaService.whatsAppAccount.findUnique.mockResolvedValue({
        User: { email: 'parent@example.com' },
      });
      mockPrismaService.appConfig.create.mockResolvedValue({
        ...mockAccountConfig,
        alertEmail: 'parent@example.com',
      });

      const result = await service.getConfig('account-1');

      expect(prismaService.appConfig.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          Account: { connect: { id: 'account-1' } },
          alertEmail: 'parent@example.com',
        }),
      });
      expect(result.alertEmail).toBe('parent@example.com');
    });

    it('should throw NotFoundException when account does not exist', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue(null);
      mockPrismaService.whatsAppAccount.findUnique.mockResolvedValue(null);

      await expect(service.getConfig('account-1')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.getConfig('account-1')).rejects.toThrow(
        'Account account-1 not found',
      );
      expect(prismaService.appConfig.create).not.toHaveBeenCalled();
    });
  });
});
