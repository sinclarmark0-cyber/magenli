import { Test, TestingModule } from '@nestjs/testing';
import { WhatsAppAccountService } from './account.service';
import { PrismaService } from '../../database/prisma.service';
import { ProfilePictureStorageService } from '../profile-picture-storage/profile-picture-storage.service';
import { ContactCacheService } from '../whatsapp/contact-cache.service';
import { NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';

describe('WhatsAppAccountService', () => {
  let service: WhatsAppAccountService;
  let prismaService: PrismaService;

  const mockAccount = {
    id: 'account-1',
    userId: 'user-1',
    name: 'Test Account',
    phoneNumber: '+1234567890',
    isActive: true,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
  };

  const mockPrismaService = {
    whatsAppAccount: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    appConfig: {
      create: jest.fn(),
    },
  };

  const mockProfilePictureStorageService = {
    deleteAllForAccount: jest.fn().mockResolvedValue(0),
  };

  const mockContactCacheService = {
    clearAccountCache: jest.fn().mockResolvedValue(0),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WhatsAppAccountService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: ProfilePictureStorageService,
          useValue: mockProfilePictureStorageService,
        },
        {
          provide: ContactCacheService,
          useValue: mockContactCacheService,
        },
      ],
    }).compile();

    service = module.get<WhatsAppAccountService>(WhatsAppAccountService);
    prismaService = module.get<PrismaService>(PrismaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getAccountsForUser', () => {
    it('should return all accounts for a user', async () => {
      const accounts = [mockAccount, { ...mockAccount, id: 'account-2', name: 'Second Account' }];
      mockPrismaService.whatsAppAccount.findMany.mockResolvedValue(accounts);

      const result = await service.getAccountsForUser('user-1');

      expect(result).toEqual(accounts);
      expect(mockPrismaService.whatsAppAccount.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        orderBy: { createdAt: 'asc' },
        select: expect.any(Object),
      });
    });

    it('should return empty array when user has no accounts', async () => {
      mockPrismaService.whatsAppAccount.findMany.mockResolvedValue([]);

      const result = await service.getAccountsForUser('user-1');

      expect(result).toEqual([]);
    });
  });

  describe('getAccount', () => {
    it('should return account by ID', async () => {
      mockPrismaService.whatsAppAccount.findUnique.mockResolvedValue(mockAccount);

      const result = await service.getAccount('account-1');

      expect(result).toEqual(mockAccount);
      expect(mockPrismaService.whatsAppAccount.findUnique).toHaveBeenCalledWith({
        where: { id: 'account-1' },
      });
    });

    it('should throw NotFoundException when account not found', async () => {
      mockPrismaService.whatsAppAccount.findUnique.mockResolvedValue(null);

      await expect(service.getAccount('non-existent')).rejects.toThrow(NotFoundException);
    });
  });

  describe('createAccount', () => {
    it('should create a new account', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(2);
      mockPrismaService.whatsAppAccount.create.mockResolvedValue(mockAccount);

      const result = await service.createAccount('user-1', { name: 'Test Account' });

      expect(result).toEqual(mockAccount);
      expect(mockPrismaService.whatsAppAccount.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          name: 'Test Account',
          updatedAt: expect.any(Date),
          AppConfig: {
            create: expect.objectContaining({
              alertRecipient: '',
              alertEmail: null,
              confidenceThreshold: 70,
            }),
          },
        }),
      });
    });

    it('should create a new account with default alert email', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(2);
      mockPrismaService.whatsAppAccount.create.mockResolvedValue(mockAccount);

      await service.createAccount('user-1', { name: 'Test Account' }, 'parent@example.com');

      expect(mockPrismaService.whatsAppAccount.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          AppConfig: {
            create: expect.objectContaining({
              alertEmail: 'parent@example.com',
            }),
          },
        }),
      });
    });

    it('should trim whitespace from account name', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(2);
      mockPrismaService.whatsAppAccount.create.mockResolvedValue(mockAccount);

      await service.createAccount('user-1', { name: '  Test Account  ' });

      expect(mockPrismaService.whatsAppAccount.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          name: 'Test Account',
          AppConfig: expect.any(Object),
        }),
      });
    });

    it('should throw BadRequestException when user has 3 accounts', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(3);

      await expect(service.createAccount('user-1', { name: 'Test' })).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.createAccount('user-1', { name: 'Test' })).rejects.toThrow(
        'Maximum 3 accounts allowed per user',
      );
    });

    it('should throw BadRequestException when name is empty', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(2);

      await expect(service.createAccount('user-1', { name: '' })).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.createAccount('user-1', { name: '   ' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when name exceeds 50 characters', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(2);
      const longName = 'a'.repeat(51);

      await expect(service.createAccount('user-1', { name: longName })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException on duplicate name', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(2);
      mockPrismaService.whatsAppAccount.create.mockRejectedValue({ code: 'P2002' });

      await expect(service.createAccount('user-1', { name: 'Test' })).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('updateAccount', () => {
    it('should update account name', async () => {
      const updated = { ...mockAccount, name: 'Updated Name' };
      mockPrismaService.whatsAppAccount.update.mockResolvedValue(updated);

      const result = await service.updateAccount('account-1', { name: 'Updated Name' });

      expect(result).toEqual(updated);
      expect(mockPrismaService.whatsAppAccount.update).toHaveBeenCalledWith({
        where: { id: 'account-1' },
        data: expect.objectContaining({
          name: 'Updated Name',
          updatedAt: expect.any(Date),
        }),
      });
    });

    it('should update phone number', async () => {
      const updated = { ...mockAccount, phoneNumber: '+9876543210' };
      mockPrismaService.whatsAppAccount.update.mockResolvedValue(updated);

      const result = await service.updateAccount('account-1', { phoneNumber: '+9876543210' });

      expect(result).toEqual(updated);
    });

    it('should trim whitespace from updated name', async () => {
      mockPrismaService.whatsAppAccount.update.mockResolvedValue(mockAccount);

      await service.updateAccount('account-1', { name: '  Updated  ' });

      expect(mockPrismaService.whatsAppAccount.update).toHaveBeenCalledWith({
        where: { id: 'account-1' },
        data: expect.objectContaining({
          name: 'Updated',
        }),
      });
    });

    it('should throw BadRequestException when name is empty', async () => {
      await expect(service.updateAccount('account-1', { name: '' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when name exceeds 50 characters', async () => {
      const longName = 'a'.repeat(51);

      await expect(service.updateAccount('account-1', { name: longName })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw NotFoundException when account not found', async () => {
      mockPrismaService.whatsAppAccount.update.mockRejectedValue({ code: 'P2025' });

      await expect(service.updateAccount('non-existent', { name: 'Test' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw BadRequestException on duplicate name', async () => {
      mockPrismaService.whatsAppAccount.update.mockRejectedValue({ code: 'P2002' });

      await expect(service.updateAccount('account-1', { name: 'Duplicate' })).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('deleteAccount', () => {
    it('should delete an account and clear contact cache', async () => {
      mockPrismaService.whatsAppAccount.delete.mockResolvedValue(mockAccount);

      await service.deleteAccount('account-1');

      expect(mockPrismaService.whatsAppAccount.delete).toHaveBeenCalledWith({
        where: { id: 'account-1' },
      });
      expect(mockContactCacheService.clearAccountCache).toHaveBeenCalledWith('account-1');
    });

    it('should throw NotFoundException when account not found', async () => {
      mockPrismaService.whatsAppAccount.delete.mockRejectedValue({ code: 'P2025' });

      await expect(service.deleteAccount('non-existent')).rejects.toThrow(NotFoundException);
    });
  });

  describe('validateOwnership', () => {
    it('should pass validation when account belongs to user', async () => {
      mockPrismaService.whatsAppAccount.findUnique.mockResolvedValue({
        userId: 'user-1',
      });

      await expect(service.validateOwnership('user-1', 'account-1')).resolves.not.toThrow();
    });

    it('should throw NotFoundException when account not found', async () => {
      mockPrismaService.whatsAppAccount.findUnique.mockResolvedValue(null);

      await expect(service.validateOwnership('user-1', 'account-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ForbiddenException when account belongs to different user', async () => {
      mockPrismaService.whatsAppAccount.findUnique.mockResolvedValue({
        userId: 'other-user',
      });

      await expect(service.validateOwnership('user-1', 'account-1')).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.validateOwnership('user-1', 'account-1')).rejects.toThrow(
        'You do not have access to this account',
      );
    });
  });

  describe('countUserAccounts', () => {
    it('should return account count for user', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(3);

      const result = await service.countUserAccounts('user-1');

      expect(result).toBe(3);
      expect(mockPrismaService.whatsAppAccount.count).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
    });

    it('should return 0 when user has no accounts', async () => {
      mockPrismaService.whatsAppAccount.count.mockResolvedValue(0);

      const result = await service.countUserAccounts('user-1');

      expect(result).toBe(0);
    });
  });

  describe('updatePhoneNumber', () => {
    it('should update phone number after connection', async () => {
      const updated = { ...mockAccount, phoneNumber: '+9876543210' };
      mockPrismaService.whatsAppAccount.update.mockResolvedValue(updated);

      const result = await service.updatePhoneNumber('account-1', '+9876543210');

      expect(result).toEqual(updated);
      expect(mockPrismaService.whatsAppAccount.update).toHaveBeenCalledWith({
        where: { id: 'account-1' },
        data: {
          phoneNumber: '+9876543210',
          updatedAt: expect.any(Date),
        },
      });
    });
  });

  describe('multi-user isolation', () => {
    it('should not return accounts from other users', async () => {
      mockPrismaService.whatsAppAccount.findMany.mockResolvedValue([mockAccount]);

      const user1Accounts = await service.getAccountsForUser('user-1');
      const user2Accounts = await service.getAccountsForUser('user-2');

      expect(mockPrismaService.whatsAppAccount.findMany).toHaveBeenCalledTimes(2);
      expect(mockPrismaService.whatsAppAccount.findMany).toHaveBeenNthCalledWith(1, {
        where: { userId: 'user-1' },
        orderBy: { createdAt: 'asc' },
        select: expect.any(Object),
      });
      expect(mockPrismaService.whatsAppAccount.findMany).toHaveBeenNthCalledWith(2, {
        where: { userId: 'user-2' },
        orderBy: { createdAt: 'asc' },
        select: expect.any(Object),
      });
    });

    it('should enforce account limit per user independently', async () => {
      mockPrismaService.whatsAppAccount.count
        .mockResolvedValueOnce(5) // user-1 has 5
        .mockResolvedValueOnce(2); // user-2 has 2

      await expect(service.createAccount('user-1', { name: 'Test' })).rejects.toThrow();

      mockPrismaService.whatsAppAccount.create.mockResolvedValue(mockAccount);
      await expect(service.createAccount('user-2', { name: 'Test' })).resolves.toBeDefined();
    });
  });
});
