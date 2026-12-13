import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsService } from './notifications.service';
import { PrismaService } from '../../database/prisma.service';
import { ConfigService } from '@nestjs/config';
import * as webpush from 'web-push';

jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));

describe('NotificationsService', () => {
  let service: NotificationsService;
  let prismaService: PrismaService;
  let configService: ConfigService;

  const mockSubscription = {
    id: 'sub-1',
    userId: 'user-1',
    endpoint: 'https://fcm.googleapis.com/fcm/send/subscription-1',
    p256dh: 'test-p256dh-key',
    auth: 'test-auth-key',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPrismaService = {
    pushSubscription: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'VAPID_PUBLIC_KEY') return 'test-public-key';
      if (key === 'VAPID_PRIVATE_KEY') return 'test-private-key';
      if (key === 'VAPID_SUBJECT') return 'mailto:test@example.com';
      return null;
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    // Restore default implementation after clearAllMocks (clearAllMocks does not reset mockReturnValue overrides)
    mockConfigService.get.mockImplementation((key: string) => {
      if (key === 'VAPID_PUBLIC_KEY') return 'test-public-key';
      if (key === 'VAPID_PRIVATE_KEY') return 'test-private-key';
      if (key === 'VAPID_SUBJECT') return 'mailto:test@example.com';
      return null;
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
    prismaService = module.get<PrismaService>(PrismaService);
    configService = module.get<ConfigService>(ConfigService);

    // Initialize VAPID
    service.onModuleInit();
  });

  describe('initialization', () => {
    it('should configure VAPID on module init', () => {
      expect(webpush.setVapidDetails).toHaveBeenCalledWith(
        'mailto:test@example.com',
        'test-public-key',
        'test-private-key',
      );
    });

    it('should handle missing VAPID keys gracefully', () => {
      const serviceWithoutKeys = new NotificationsService(
        prismaService as any,
        {
          get: jest.fn(() => null),
        } as any,
      );

      expect(() => serviceWithoutKeys.onModuleInit()).not.toThrow();
    });
  });

  describe('getVapidPublicKey', () => {
    it('should return VAPID public key', () => {
      const key = service.getVapidPublicKey();
      expect(key).toBe('test-public-key');
    });

    it('should return null when key not configured', () => {
      mockConfigService.get.mockReturnValue(null);
      const key = service.getVapidPublicKey();
      expect(key).toBeNull();
    });
  });

  describe('isPushEnabled', () => {
    it('should return true when VAPID is configured', () => {
      expect(service.isPushEnabled()).toBe(true);
    });

    it('should return false when VAPID is not configured', () => {
      const serviceWithoutVapid = new NotificationsService(
        prismaService as any,
        {
          get: jest.fn(() => null),
        } as any,
      );
      serviceWithoutVapid.onModuleInit();

      expect(serviceWithoutVapid.isPushEnabled()).toBe(false);
    });
  });

  describe('subscribe', () => {
    it('should create new subscription', async () => {
      mockPrismaService.pushSubscription.findUnique.mockResolvedValue(null);
      mockPrismaService.pushSubscription.create.mockResolvedValue(mockSubscription);

      const result = await service.subscribe('user-1', {
        endpoint: 'https://fcm.googleapis.com/fcm/send/subscription-1',
        keys: {
          p256dh: 'test-p256dh-key',
          auth: 'test-auth-key',
        },
      });

      expect(result).toEqual(mockSubscription);
      expect(mockPrismaService.pushSubscription.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          endpoint: 'https://fcm.googleapis.com/fcm/send/subscription-1',
        }),
      });
    });

    it('should update existing subscription for same user', async () => {
      mockPrismaService.pushSubscription.findUnique.mockResolvedValue(mockSubscription);
      mockPrismaService.pushSubscription.update.mockResolvedValue(mockSubscription);

      const result = await service.subscribe('user-1', {
        endpoint: mockSubscription.endpoint,
        keys: {
          p256dh: 'new-p256dh-key',
          auth: 'new-auth-key',
        },
      });

      expect(mockPrismaService.pushSubscription.update).toHaveBeenCalledWith({
        where: { id: mockSubscription.id },
        data: expect.objectContaining({
          p256dh: 'new-p256dh-key',
          auth: 'new-auth-key',
        }),
      });
    });

    it('rejects subscriptions for unsupported hosts before accessing storage', async () => {
      await expect(service.subscribe('user-1', {
        endpoint: 'https://example.com/push',
        keys: { p256dh: 'test-key', auth: 'test-auth' },
      })).rejects.toThrow('Unsupported push subscription endpoint');
      expect(mockPrismaService.pushSubscription.findUnique).not.toHaveBeenCalled();
    });

    it('should throw error when endpoint belongs to different user', async () => {
      const differentUserSub = { ...mockSubscription, userId: 'user-2' };
      mockPrismaService.pushSubscription.findUnique.mockResolvedValue(differentUserSub);

      await expect(
        service.subscribe('user-1', {
          endpoint: mockSubscription.endpoint,
          keys: {
            p256dh: 'test-p256dh-key',
            auth: 'test-auth-key',
          },
        }),
      ).rejects.toThrow('Subscription endpoint already registered');
    });
  });

  describe('unsubscribe', () => {
    it('should remove subscription', async () => {
      mockPrismaService.pushSubscription.findUnique.mockResolvedValue(mockSubscription);
      mockPrismaService.pushSubscription.delete.mockResolvedValue(mockSubscription);

      const result = await service.unsubscribe('user-1', mockSubscription.endpoint);

      expect(result.success).toBe(true);
      expect(mockPrismaService.pushSubscription.delete).toHaveBeenCalledWith({
        where: { id: mockSubscription.id },
      });
    });

    it('should return success when subscription not found', async () => {
      mockPrismaService.pushSubscription.findUnique.mockResolvedValue(null);

      const result = await service.unsubscribe('user-1', 'non-existent');

      expect(result.success).toBe(true);
      expect(result.message).toBe('Subscription not found');
      expect(mockPrismaService.pushSubscription.delete).not.toHaveBeenCalled();
    });

    it('should throw error when subscription belongs to different user', async () => {
      const differentUserSub = { ...mockSubscription, userId: 'user-2' };
      mockPrismaService.pushSubscription.findUnique.mockResolvedValue(differentUserSub);

      await expect(
        service.unsubscribe('user-1', mockSubscription.endpoint),
      ).rejects.toThrow('Subscription does not belong to this user');
    });
  });

  describe('getUserSubscriptions', () => {
    it('should return all subscriptions for a user', async () => {
      const subscriptions = [
        mockSubscription,
        { ...mockSubscription, id: 'sub-2', endpoint: 'https://example.com/sub-2' },
      ];
      mockPrismaService.pushSubscription.findMany.mockResolvedValue(subscriptions);

      const result = await service.getUserSubscriptions('user-1');

      expect(result).toHaveLength(2);
      expect(mockPrismaService.pushSubscription.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        select: expect.any(Object),
      });
    });

    it('should return empty array when user has no subscriptions', async () => {
      mockPrismaService.pushSubscription.findMany.mockResolvedValue([]);

      const result = await service.getUserSubscriptions('user-1');

      expect(result).toEqual([]);
    });
  });

  describe('sendPushToUser', () => {
    beforeEach(() => {
      (webpush.sendNotification as jest.Mock).mockResolvedValue({ statusCode: 201 });
    });

    it('should send push notification to all user devices', async () => {
      mockPrismaService.pushSubscription.findMany.mockResolvedValue([mockSubscription]);

      const payload = {
        title: 'Test',
        body: 'Test message',
      };

      const result = await service.sendPushToUser('user-1', payload);

      expect(result.sent).toBe(1);
      expect(result.failed).toBe(0);
      expect(webpush.sendNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          endpoint: mockSubscription.endpoint,
        }),
        JSON.stringify(payload),
        expect.objectContaining({
          urgency: 'high',
        }),
      );
    });

    it('should handle multiple subscriptions', async () => {
      const subscriptions = [
        mockSubscription,
        { ...mockSubscription, id: 'sub-2', endpoint: 'https://updates.push.services.mozilla.com/sub-2' },
      ];
      mockPrismaService.pushSubscription.findMany.mockResolvedValue(subscriptions);

      const result = await service.sendPushToUser('user-1', {
        title: 'Test',
        body: 'Test message',
      });

      expect(result.sent).toBe(2);
      expect(result.failed).toBe(0);
      expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
    });

    it('skips stored subscriptions for unsupported endpoints', async () => {
      mockPrismaService.pushSubscription.findMany.mockResolvedValue([
        { ...mockSubscription, endpoint: 'https://example.com/old-subscription' },
      ]);

      await expect(service.sendPushToUser('user-1', {
        title: 'Test',
        body: 'Test message',
      })).resolves.toEqual({ sent: 0, failed: 1 });
      expect(webpush.sendNotification).not.toHaveBeenCalled();
    });

    it('should remove expired subscriptions', async () => {
      mockPrismaService.pushSubscription.findMany.mockResolvedValue([mockSubscription]);
      (webpush.sendNotification as jest.Mock).mockRejectedValue({ statusCode: 410 });

      const result = await service.sendPushToUser('user-1', {
        title: 'Test',
        body: 'Test message',
      });

      expect(result.sent).toBe(0);
      expect(result.failed).toBe(1);
      expect(mockPrismaService.pushSubscription.delete).toHaveBeenCalledWith({
        where: { id: mockSubscription.id },
      });
    });

    it('should handle send failures gracefully', async () => {
      mockPrismaService.pushSubscription.findMany.mockResolvedValue([mockSubscription]);
      (webpush.sendNotification as jest.Mock).mockRejectedValue(new Error('Network error'));

      const result = await service.sendPushToUser('user-1', {
        title: 'Test',
        body: 'Test message',
      });

      expect(result.sent).toBe(0);
      expect(result.failed).toBe(1);
    });

    it('should return zeros when no subscriptions', async () => {
      mockPrismaService.pushSubscription.findMany.mockResolvedValue([]);

      const result = await service.sendPushToUser('user-1', {
        title: 'Test',
        body: 'Test message',
      });

      expect(result.sent).toBe(0);
      expect(result.failed).toBe(0);
      expect(webpush.sendNotification).not.toHaveBeenCalled();
    });

    it('should not send when VAPID not configured', async () => {
      const serviceWithoutVapid = new NotificationsService(
        prismaService as any,
        {
          get: jest.fn(() => null),
        } as any,
      );
      serviceWithoutVapid.onModuleInit();

      const result = await serviceWithoutVapid.sendPushToUser('user-1', {
        title: 'Test',
        body: 'Test message',
      });

      expect(result.sent).toBe(0);
      expect(result.failed).toBe(0);
      expect(webpush.sendNotification).not.toHaveBeenCalled();
    });
  });

  describe('sendDetectionAlert', () => {
    beforeEach(() => {
      mockPrismaService.pushSubscription.findMany.mockResolvedValue([mockSubscription]);
      (webpush.sendNotification as jest.Mock).mockResolvedValue({ statusCode: 201 });
    });

    it('should send detection alert with proper payload', async () => {
      const detection = {
        id: 'detection-1',
        category: 'SEXUAL_CONTENT',
        confidence: 85,
        senderName: 'John Doe',
        chatName: 'Private Chat',
        accountName: 'Test Account',
      };

      await service.sendDetectionAlert('user-1', detection);

      expect(webpush.sendNotification).toHaveBeenCalledWith(
        expect.any(Object),
        expect.stringContaining('SEXUAL CONTENT'),
        expect.objectContaining({
          urgency: 'high',
        }),
      );

      const callArgs = (webpush.sendNotification as jest.Mock).mock.calls[0];
      const payload = JSON.parse(callArgs[1]);

      expect(payload.title).toContain('SEXUAL CONTENT');
      expect(payload.body).toContain('John Doe');
      expect(payload.body).toContain('Private Chat');
      expect(payload.body).toContain('Test Account');
      expect(payload.body).toContain('85%');
      expect(payload.data.detectionId).toBe('detection-1');
    });

    it('should format category correctly', async () => {
      const detection = {
        id: 'detection-1',
        category: 'CHILD_SAFETY_CONCERN',
        confidence: 90,
        senderName: 'Sender',
        chatName: 'Chat',
        accountName: 'Account',
      };

      await service.sendDetectionAlert('user-1', detection);

      const callArgs = (webpush.sendNotification as jest.Mock).mock.calls[0];
      const payload = JSON.parse(callArgs[1]);

      expect(payload.title).toContain('CHILD SAFETY CONCERN');
    });

    it('should include detection URL in payload', async () => {
      const detection = {
        id: 'detection-123',
        category: 'HARASSMENT',
        confidence: 75,
        senderName: 'Sender',
        chatName: 'Chat',
        accountName: 'Account',
      };

      await service.sendDetectionAlert('user-1', detection);

      const callArgs = (webpush.sendNotification as jest.Mock).mock.calls[0];
      const payload = JSON.parse(callArgs[1]);

      expect(payload.data.url).toBe('/detections?id=detection-123');
    });
  });

  describe('multi-user isolation', () => {
    it('should only send to subscriptions owned by user', async () => {
      mockPrismaService.pushSubscription.findMany.mockResolvedValue([]);

      await service.sendPushToUser('user-1', { title: 'Test', body: 'Test' });
      await service.sendPushToUser('user-2', { title: 'Test', body: 'Test' });

      expect(mockPrismaService.pushSubscription.findMany).toHaveBeenNthCalledWith(1, {
        where: { userId: 'user-1' },
      });

      expect(mockPrismaService.pushSubscription.findMany).toHaveBeenNthCalledWith(2, {
        where: { userId: 'user-2' },
      });
    });
  });
});
