import { Test, TestingModule } from '@nestjs/testing';
import { MessageService, CreateMessageDto } from './message.service';
import { PrismaService } from '../../database/prisma.service';
import { MessageType } from '../../shared/prisma-types';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { LocalMediaService } from '../media-storage/local-media.service';
import { QueueService } from '../queue/queue.service';
import { ChannelCacheService } from '../whatsapp/channel-cache.service';
import { GroupCacheService } from '../whatsapp/group-cache.service';

describe('MessageService', () => {
  let service: MessageService;
  let prismaService: PrismaService;
  let cacheManager: Cache;

  const mockPrismaService = {
    message: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      deleteMany: jest.fn(),
    },
    whatsAppAccount: {
      findMany: jest.fn(),
    },
    chatInsights: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    behavioralAlert: {
      deleteMany: jest.fn(),
    },
    timelineSnapshot: {
      deleteMany: jest.fn(),
    },
    timelineAnomaly: {
      deleteMany: jest.fn(),
    },
    userInsightsCache: {
      findUnique: jest.fn(),
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn((ops) => Promise.all(ops)),
  };

  const mockCacheManager = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
  };

  const mockLocalMediaService = {
    downloadMedia: jest.fn(),
    deleteMedia: jest.fn(),
  };

  const mockQueueService = {
    send: jest.fn(),
  };

  const mockChannelCacheService = {
    clearAccountCache: jest.fn(),
  };

  const mockGroupCacheService = {
    clearAccountCache: jest.fn(),
  };

  const mockMessage = {
    id: 'msg-1',
    userId: 'user-1',
    accountId: 'account-1',
    whatsappMessageId: 'wa-msg-123',
    chatId: 'chat-1',
    chatName: 'Test Chat',
    senderId: 'sender-1',
    senderName: 'John Doe',
    timestamp: new Date('2024-01-01'),
    type: MessageType.TEXT,
    content: 'Test message content',
    mediaUrl: null,
    mediaKey: null,
    hasMedia: false,
    isAnalyzed: false,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MessageService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: CACHE_MANAGER,
          useValue: mockCacheManager,
        },
        {
          provide: LocalMediaService,
          useValue: mockLocalMediaService,
        },
        {
          provide: QueueService,
          useValue: mockQueueService,
        },
        {
          provide: ChannelCacheService,
          useValue: mockChannelCacheService,
        },
        {
          provide: GroupCacheService,
          useValue: mockGroupCacheService,
        },
      ],
    }).compile();

    service = module.get<MessageService>(MessageService);
    prismaService = module.get<PrismaService>(PrismaService);
    cacheManager = module.get<Cache>(CACHE_MANAGER);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getUserInsights', () => {
    it.each([
      { accountId: undefined, where: { Account: { userId: 'user-1' } } },
      { accountId: 'account-1', where: { Account: { userId: 'user-1' }, accountId: 'account-1' } },
    ])('scopes fallback topic aggregation to the signed-in user for account $accountId', async ({ accountId, where }) => {
      mockPrismaService.userInsightsCache.findUnique.mockResolvedValue(null);
      mockPrismaService.message.findMany.mockResolvedValue([]);
      mockPrismaService.chatInsights.findMany.mockResolvedValue([
        { topics: JSON.stringify([{ name: 'School', count: 2 }]) },
      ]);

      const result = await service.getUserInsights('user-1', accountId, 'English');

      expect(result.topics).toEqual([{ name: 'School', messageCount: 2 }]);
      expect(mockPrismaService.chatInsights.findMany).toHaveBeenCalledWith({
        where,
        select: { topics: true },
      });
    });
  });

  describe('createMessage', () => {
    it('should create a message successfully', async () => {
      const createDto: CreateMessageDto = {
        userId: 'user-1',
        accountId: 'account-1',
        whatsappMessageId: 'wa-msg-123',
        chatId: 'chat-1',
        chatName: 'Test Chat',
        senderId: 'sender-1',
        senderName: 'John Doe',
        timestamp: new Date('2024-01-01'),
        type: MessageType.TEXT,
        content: 'Test message content',
        hasMedia: false,
      };

      mockPrismaService.message.create.mockResolvedValue(mockMessage);

      const result = await service.createMessage(createDto);

      expect(prismaService.message.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          whatsappMessageId: 'wa-msg-123',
          content: 'Test message content',
          isAnalyzed: false,
        }),
      });
      expect(result.whatsappMessageId).toBe('wa-msg-123');
      expect(result.content).toBe('Test message content');
    });

    it('should create a message with media', async () => {
      const createDto: CreateMessageDto = {
        userId: 'user-1',
        accountId: 'account-1',
        whatsappMessageId: 'wa-msg-124',
        chatId: 'chat-1',
        senderId: 'sender-1',
        senderName: 'Jane Doe',
        timestamp: new Date('2024-01-01'),
        type: MessageType.IMAGE,
        mediaUrl: 'https://example.com/image.jpg',
        mediaKey: 'media-key-123',
        hasMedia: true,
      };

      const messageWithMedia = { 
        ...mockMessage, 
        id: 'msg-2', 
        whatsappMessageId: 'wa-msg-124', 
        type: MessageType.IMAGE, 
        hasMedia: true,
        mediaUrl: 'https://example.com/image.jpg',
        mediaKey: 'media-key-123',
        senderName: 'Jane Doe',
        senderId: 'sender-2',
      };
      mockPrismaService.message.create.mockResolvedValue(messageWithMedia);

      const result = await service.createMessage(createDto);

      expect(result.type).toBe(MessageType.IMAGE);
      expect(result.hasMedia).toBe(true);
      expect(result.mediaUrl).toBe('https://example.com/image.jpg');
    });

    it('should invalidate stats cache after creating message', async () => {
      const createDto: CreateMessageDto = {
        userId: 'user-1',
        accountId: 'account-1',
        whatsappMessageId: 'wa-msg-125',
        chatId: 'chat-1',
        senderId: 'sender-1',
        senderName: 'Test User',
        timestamp: new Date('2024-01-01'),
        type: MessageType.TEXT,
        hasMedia: false,
      };

      mockPrismaService.message.create.mockResolvedValue(mockMessage);

      await service.createMessage(createDto);

      expect(cacheManager.del).toHaveBeenCalled();
    });
  });

  describe('messageExistsForUser', () => {
    it('should return true if message exists for user', async () => {
      mockPrismaService.message.findFirst.mockResolvedValue(mockMessage);

      const result = await service.messageExistsForUser('user-1', 'wa-msg-123');

      expect(prismaService.message.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          whatsappMessageId: 'wa-msg-123',
        },
        select: { id: true },
      });
      expect(result).toBe(true);
    });

    it('should return false if message does not exist', async () => {
      mockPrismaService.message.findFirst.mockResolvedValue(null);

      const result = await service.messageExistsForUser('user-1', 'nonexistent');

      expect(result).toBe(false);
    });
  });

  describe('getMessageByWhatsAppIdForUser', () => {
    it('should return message for specific user', async () => {
      mockPrismaService.message.findFirst.mockResolvedValue(mockMessage);

      const result = await service.getMessageByWhatsAppIdForUser('user-1', 'wa-msg-123');

      expect(prismaService.message.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          whatsappMessageId: 'wa-msg-123',
        },
      });
      expect(result).toEqual(mockMessage);
    });

    it('should return null if message not found', async () => {
      mockPrismaService.message.findFirst.mockResolvedValue(null);

      const result = await service.getMessageByWhatsAppIdForUser('user-1', 'nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('deleteAllMessages', () => {
    it('should delete messages, media, and derived insight data for a specific account', async () => {
      mockPrismaService.message.findMany.mockResolvedValue([
        { id: 'msg-1', mediaKey: 'media-1' },
      ]);
      mockPrismaService.message.deleteMany.mockResolvedValue({ count: 3 });
      mockPrismaService.chatInsights.deleteMany.mockResolvedValue({ count: 2 });
      mockPrismaService.behavioralAlert.deleteMany.mockResolvedValue({ count: 1 });
      mockPrismaService.timelineSnapshot.deleteMany.mockResolvedValue({ count: 5 });
      mockPrismaService.timelineAnomaly.deleteMany.mockResolvedValue({ count: 0 });
      mockPrismaService.userInsightsCache.deleteMany.mockResolvedValue({ count: 1 });
      mockLocalMediaService.deleteMedia.mockResolvedValue(undefined);
      mockChannelCacheService.clearAccountCache.mockResolvedValue(2);
      mockGroupCacheService.clearAccountCache.mockResolvedValue(3);

      const result = await service.deleteAllMessages('user-1', 'account-1');

      expect(prismaService.whatsAppAccount.findMany).not.toHaveBeenCalled();
      expect(prismaService.message.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', accountId: 'account-1' },
      });
      expect(prismaService.chatInsights.deleteMany).toHaveBeenCalledWith({
        where: { accountId: { in: ['account-1'] } },
      });
      expect(prismaService.behavioralAlert.deleteMany).toHaveBeenCalledWith({
        where: { accountId: { in: ['account-1'] } },
      });
      expect(prismaService.timelineSnapshot.deleteMany).toHaveBeenCalledWith({
        where: { accountId: { in: ['account-1'] } },
      });
      expect(prismaService.timelineAnomaly.deleteMany).toHaveBeenCalledWith({
        where: { accountId: { in: ['account-1'] } },
      });
      expect(prismaService.userInsightsCache.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', accountId: 'account-1' },
      });
      expect(mockLocalMediaService.deleteMedia).toHaveBeenCalledWith('media-1');
      expect(mockChannelCacheService.clearAccountCache).toHaveBeenCalledWith('account-1');
      expect(mockGroupCacheService.clearAccountCache).toHaveBeenCalledWith('account-1');
      expect(cacheManager.del).toHaveBeenCalledWith('stats:user-1');
      expect(cacheManager.del).toHaveBeenCalledWith('stats:user-1:account-1');
      expect(result.success).toBe(true);
      expect(result.deletedCount).toBe(3);
      expect(result.deletedChatInsightsCount).toBe(2);
      expect(result.deletedBehavioralAlertsCount).toBe(1);
      expect(result.deletedTimelineSnapshotsCount).toBe(5);
      expect(result.deletedUserInsightsCacheCount).toBe(1);
      expect(result.deletedChannelsCount).toBe(2);
      expect(result.deletedGroupsCount).toBe(3);
    });

    it('should delete insight data across all accounts when no accountId is provided', async () => {
      mockPrismaService.whatsAppAccount.findMany.mockResolvedValue([
        { id: 'account-1' },
        { id: 'account-2' },
      ]);
      mockPrismaService.message.findMany.mockResolvedValue([]);
      mockPrismaService.message.deleteMany.mockResolvedValue({ count: 10 });
      mockPrismaService.chatInsights.deleteMany.mockResolvedValue({ count: 4 });
      mockPrismaService.behavioralAlert.deleteMany.mockResolvedValue({ count: 2 });
      mockPrismaService.timelineSnapshot.deleteMany.mockResolvedValue({ count: 8 });
      mockPrismaService.timelineAnomaly.deleteMany.mockResolvedValue({ count: 1 });
      mockPrismaService.userInsightsCache.deleteMany.mockResolvedValue({ count: 3 });
      mockChannelCacheService.clearAccountCache.mockResolvedValue(4);
      mockGroupCacheService.clearAccountCache.mockResolvedValue(5);

      const result = await service.deleteAllMessages('user-1');

      expect(prismaService.whatsAppAccount.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        select: { id: true },
      });
      expect(prismaService.chatInsights.deleteMany).toHaveBeenCalledWith({
        where: { accountId: { in: ['account-1', 'account-2'] } },
      });
      expect(prismaService.userInsightsCache.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(mockChannelCacheService.clearAccountCache).toHaveBeenCalledWith('account-1');
      expect(mockChannelCacheService.clearAccountCache).toHaveBeenCalledWith('account-2');
      expect(mockGroupCacheService.clearAccountCache).toHaveBeenCalledWith('account-1');
      expect(mockGroupCacheService.clearAccountCache).toHaveBeenCalledWith('account-2');
      expect(cacheManager.del).toHaveBeenCalledWith('stats:user-1');
      expect(cacheManager.del).not.toHaveBeenCalledWith('stats:user-1:account-1');
      expect(result.success).toBe(true);
      expect(result.deletedCount).toBe(10);
      expect(result.deletedUserInsightsCacheCount).toBe(3);
      expect(result.deletedChannelsCount).toBe(8);
      expect(result.deletedGroupsCount).toBe(10);
    });
  });
});
