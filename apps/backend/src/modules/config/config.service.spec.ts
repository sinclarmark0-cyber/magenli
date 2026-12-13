import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { decrypt, encrypt } from '@magenli/shared';
import { ConfigService } from './config.service';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../../database/prisma.service';
import { HarmCategory, getDefaultEnabledCategoriesString } from '../../shared/prisma-types';

describe('ConfigService', () => {
  let service: ConfigService;
  let prismaService: PrismaService;
  const originalEncryptionKey = process.env.CONFIG_ENCRYPTION_KEY;

  const mockPrismaService = {
    appConfig: {
      findUnique: jest.fn(),
      create: jest.fn(),
      upsert: jest.fn(),
    },
    whatsAppAccount: {
      findUnique: jest.fn(),
    },
  };

  const mockEmailService = {
    verifyGmailCredentials: jest.fn(),
  };

  const mockAccountConfig = {
    id: 'config-1',
    accountId: 'account-1',
    alertRecipient: 'test@example.com',
    alertEmail: null,
    forwardVideos: false,
    confidenceThreshold: 75,
    enabledCategories: getDefaultEnabledCategoriesString(),
    maxForwardsPerHour: 10,
    contextMessageCount: 20,
    retentionDays: 15,
    notifyOnWhatsappDisconnect: true,
    privacyMode: false,
    excludedContacts: '[]',
    excludedGroups: '[]',
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
  };

  beforeEach(async () => {
    process.env.CONFIG_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConfigService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: EmailService,
          useValue: mockEmailService,
        },
      ],
    }).compile();

    service = module.get<ConfigService>(ConfigService);
    prismaService = module.get<PrismaService>(PrismaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    if (originalEncryptionKey === undefined) {
      delete process.env.CONFIG_ENCRYPTION_KEY;
    } else {
      process.env.CONFIG_ENCRYPTION_KEY = originalEncryptionKey;
    }
  });

  describe('getConfig', () => {
    it('should return existing configuration', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue(mockAccountConfig);

      const result = await service.getConfig('account-1');

      expect(prismaService.appConfig.findUnique).toHaveBeenCalledWith({
        where: { accountId: 'account-1' },
      });
      expect(result.accountId).toBe('account-1');
      expect(result.alertRecipient).toBe('test@example.com');
      expect(result.confidenceThreshold).toBe(75);
      expect(Array.isArray(result.enabledCategories)).toBe(true);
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
          accountId: 'account-1',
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

      await service.getConfig('account-1');

      expect(prismaService.appConfig.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          accountId: 'account-1',
          alertEmail: 'parent@example.com',
        }),
      });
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

    it('should parse excluded contacts and groups arrays', async () => {
      const configWithExclusions = {
        ...mockAccountConfig,
        excludedContacts: JSON.stringify(['John Doe', 'Jane Smith']),
        excludedGroups: JSON.stringify(['Test Group']),
      };
      mockPrismaService.appConfig.findUnique.mockResolvedValue(configWithExclusions);

      const result = await service.getConfig('account-1');

      expect(result.excludedContacts).toEqual(['John Doe', 'Jane Smith']);
      expect(result.excludedGroups).toEqual(['Test Group']);
    });
  });

  describe('updateConfig', () => {
    it('should update configuration with provided values', async () => {
      const updateData = {
        alertRecipient: 'new@example.com',
        confidenceThreshold: 80,
      };
      const updatedConfig = {
        ...mockAccountConfig,
        alertRecipient: 'new@example.com',
        confidenceThreshold: 80,
      };
      mockPrismaService.appConfig.upsert.mockResolvedValue(updatedConfig);

      const result = await service.updateConfig('account-1', updateData);

      expect(prismaService.appConfig.upsert).toHaveBeenCalledWith({
        where: { accountId: 'account-1' },
        update: expect.objectContaining({
          alertRecipient: 'new@example.com',
          confidenceThreshold: 80,
        }),
        create: expect.any(Object),
      });
      expect(result.alertRecipient).toBe('new@example.com');
      expect(result.confidenceThreshold).toBe(80);
    });

    it('should serialize enabledCategories array', async () => {
      const updateData = {
        enabledCategories: [HarmCategory.SEXUAL_CONTENT, HarmCategory.HARASSMENT],
      };
      const updatedConfig = {
        ...mockAccountConfig,
        enabledCategories: JSON.stringify([HarmCategory.SEXUAL_CONTENT, HarmCategory.HARASSMENT]),
      };
      mockPrismaService.appConfig.upsert.mockResolvedValue(updatedConfig);

      await service.updateConfig('account-1', updateData);

      const upsertCall = mockPrismaService.appConfig.upsert.mock.calls[0][0];
      expect(typeof upsertCall.update.enabledCategories).toBe('string');
    });

    it('should serialize excluded contacts and groups arrays', async () => {
      const updateData = {
        excludedContacts: ['Alice', 'Bob'],
        excludedGroups: ['Group 1'],
      };
      const updatedConfig = {
        ...mockAccountConfig,
        excludedContacts: JSON.stringify(['Alice', 'Bob']),
        excludedGroups: JSON.stringify(['Group 1']),
      };
      mockPrismaService.appConfig.upsert.mockResolvedValue(updatedConfig);

      await service.updateConfig('account-1', updateData);

      const upsertCall = mockPrismaService.appConfig.upsert.mock.calls[0][0];
      expect(upsertCall.update.excludedContacts).toBe(JSON.stringify(['Alice', 'Bob']));
      expect(upsertCall.update.excludedGroups).toBe(JSON.stringify(['Group 1']));
    });

    it('should create new config if it does not exist', async () => {
      const updateData = {
        alertRecipient: 'test@example.com',
      };
      mockPrismaService.appConfig.upsert.mockResolvedValue(mockAccountConfig);

      await service.updateConfig('account-1', updateData);

      expect(prismaService.appConfig.upsert).toHaveBeenCalledWith({
        where: { accountId: 'account-1' },
        update: expect.any(Object),
        create: expect.objectContaining({
          accountId: 'account-1',
          alertRecipient: 'test@example.com',
        }),
      });
    });

    it('should use default values when not provided in update', async () => {
      const updateData = {
        alertRecipient: 'test@example.com',
      };
      const updatedConfig = {
        ...mockAccountConfig,
        alertRecipient: 'test@example.com',
      };
      mockPrismaService.appConfig.upsert.mockResolvedValue(updatedConfig);

      await service.updateConfig('account-1', updateData);

      const upsertCall = mockPrismaService.appConfig.upsert.mock.calls[0][0];
      expect(upsertCall.create.confidenceThreshold).toBe(70);
      expect(upsertCall.create.maxForwardsPerHour).toBe(10);
      expect(upsertCall.create.contextMessageCount).toBe(20);
    });

    it('should encrypt Gmail app password and expose only a boolean flag', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue({
        gmailSenderEmail: null,
        gmailAppPasswordEnc: null,
      });
      mockPrismaService.appConfig.upsert.mockImplementation(async ({ update }) => ({
        ...mockAccountConfig,
        ...update,
      }));

      const result = await service.updateConfig('account-1', {
        gmailSenderEmail: 'User@Gmail.com',
        gmailAppPassword: 'abcd efgh ijkl mnop',
      });

      const upsertCall = mockPrismaService.appConfig.upsert.mock.calls[0][0];
      expect(upsertCall.update.gmailSenderEmail).toBe('user@gmail.com');
      expect(typeof upsertCall.update.gmailAppPasswordEnc).toBe('string');
      expect(decrypt(upsertCall.update.gmailAppPasswordEnc)).toBe('abcdefghijklmnop');
      expect(upsertCall.update.useGmailSender).toBe(true);
      expect(mockEmailService.verifyGmailCredentials).toHaveBeenCalledWith(
        'user@gmail.com',
        'abcdefghijklmnop',
      );
      expect(result.gmailSenderEmail).toBe('user@gmail.com');
      expect(result.gmailAppPasswordSet).toBe(true);
      expect((result as unknown as Record<string, unknown>).gmailAppPassword).toBeUndefined();
      expect((result as unknown as Record<string, unknown>).gmailAppPasswordEnc).toBeUndefined();
    });

    it('should verify the stored Gmail password when saving sender email without a new password', async () => {
      const passwordEnc = encrypt('abcdefghijklmnop');
      mockPrismaService.appConfig.findUnique.mockResolvedValue({
        gmailSenderEmail: 'user@gmail.com',
        gmailAppPasswordEnc: passwordEnc,
      });
      mockPrismaService.appConfig.upsert.mockImplementation(async ({ update }) => ({
        ...mockAccountConfig,
        gmailAppPasswordEnc: passwordEnc,
        ...update,
      }));

      const result = await service.updateConfig('account-1', {
        gmailSenderEmail: 'user@gmail.com',
      });

      expect(mockEmailService.verifyGmailCredentials).toHaveBeenCalledWith(
        'user@gmail.com',
        'abcdefghijklmnop',
      );
      expect(result.gmailAppPasswordSet).toBe(true);
    });

    it('should reject and not save Gmail credentials when SMTP verification fails', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue(null);
      mockEmailService.verifyGmailCredentials.mockRejectedValueOnce(
        new BadRequestException('Could not connect to Gmail with these credentials.'),
      );

      await expect(
        service.updateConfig('account-1', {
          gmailSenderEmail: 'user@gmail.com',
          gmailAppPassword: 'abcd efgh ijkl mnop',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrismaService.appConfig.upsert).not.toHaveBeenCalled();
    });

    it('should clear stored Gmail credentials when the sender email is removed', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue({
        gmailSenderEmail: 'user@gmail.com',
        gmailAppPasswordEnc: 'existing-encrypted',
      });
      mockPrismaService.appConfig.upsert.mockImplementation(async ({ update }) => ({
        ...mockAccountConfig,
        ...update,
      }));

      const result = await service.updateConfig('account-1', { gmailSenderEmail: '' });

      const upsertCall = mockPrismaService.appConfig.upsert.mock.calls[0][0];
      expect(upsertCall.update.gmailSenderEmail).toBeNull();
      expect(upsertCall.update.gmailAppPasswordEnc).toBeNull();
      expect(upsertCall.update.useGmailSender).toBe(false);
      expect(mockEmailService.verifyGmailCredentials).not.toHaveBeenCalled();
      expect(result.gmailSenderEmail).toBeNull();
      expect(result.gmailAppPasswordSet).toBe(false);
    });

    it('should reject an invalid Gmail sender email', async () => {
      mockPrismaService.appConfig.findUnique.mockResolvedValue(null);

      await expect(
        service.updateConfig('account-1', { gmailSenderEmail: 'not-an-email' }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrismaService.appConfig.upsert).not.toHaveBeenCalled();
    });
  });
});
