import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ConversationSummaryService } from './conversation-summary.service';
import { PrismaService } from '../../database/prisma.service';
import { WhatsAppAccountService } from '../accounts/account.service';

describe('ConversationSummaryService', () => {
  let service: ConversationSummaryService;
  let prisma: jest.Mocked<Partial<PrismaService>>;
  let txClient: any;
  let configService: jest.Mocked<Partial<ConfigService>>;
  let accountService: jest.Mocked<Partial<WhatsAppAccountService>>;

  const originalFetch = global.fetch;

  beforeEach(async () => {
    txClient = {
      conversationSummary: {
        create: jest.fn(),
        findMany: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    prisma = {
      $transaction: jest.fn(async (fn) => await fn(txClient)) as any,
      message: {
        findMany: jest.fn(),
        count: jest.fn(),
      } as any,
      conversationSummary: {
        findUnique: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn(),
        deleteMany: jest.fn(),
      } as any,
    };

    configService = {
      get: jest.fn().mockImplementation((key: string) => {
        if (key === 'OPENROUTER_API_KEY') return 'test-key';
        return undefined;
      }) as any,
    };

    accountService = {
      validateOwnership: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConversationSummaryService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: configService },
        { provide: WhatsAppAccountService, useValue: accountService },
      ],
    }).compile();

    service = module.get<ConversationSummaryService>(ConversationSummaryService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('should fetch messages and return a summary from OpenRouter', async () => {
    (prisma.message.count as jest.Mock).mockResolvedValue(2);
    (prisma.message.findMany as jest.Mock).mockResolvedValue([
      {
        senderName: 'Alice',
        content: 'Hi!',
        type: 'TEXT',
        timestamp: new Date('2026-01-01T10:00:00Z'),
        fromMe: false,
        Detection: null,
      },
      {
        senderName: 'Child',
        content: 'Hey, what\'s up?',
        type: 'TEXT',
        timestamp: new Date('2026-01-01T10:01:00Z'),
        fromMe: true,
        Detection: null,
      },
    ]);
    (prisma.conversationSummary.findUnique as jest.Mock).mockResolvedValue(null);
    (txClient.conversationSummary.create as jest.Mock).mockResolvedValue({ id: 'summary-1' });
    (txClient.conversationSummary.findMany as jest.Mock).mockResolvedValue([{ id: 'summary-1' }]);
    (txClient.conversationSummary.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'A friendly greeting exchange.' } }],
      }),
    }) as any;

    const result = await service.generateSummary('user-1', 'account-1', 'chat-1', 'en');

    expect(accountService.validateOwnership).toHaveBeenCalledWith('user-1', 'account-1');
    expect(prisma.message.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountId: 'account-1', chatId: 'chat-1' },
      }),
    );
    expect(prisma.conversationSummary.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          accountId_chatId_language_messageCount: {
            accountId: 'account-1',
            chatId: 'chat-1',
            language: 'en',
            messageCount: 2,
          },
        },
      }),
    );
    expect(prisma.message.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountId: 'account-1', chatId: 'chat-1' },
        orderBy: { timestamp: 'desc' },
        take: 100,
      }),
    );
    expect(global.fetch).toHaveBeenCalledWith(
      'https://openrouter.ai/api/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-key',
        }),
      }),
    );
    expect(txClient.conversationSummary.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          accountId: 'account-1',
          chatId: 'chat-1',
          language: 'en',
          messageCount: 2,
          summary: 'A friendly greeting exchange.',
        },
      }),
    );
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(txClient.conversationSummary.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: expect.objectContaining({ notIn: ['summary-1'] }),
        }),
      }),
    );
    expect(result.summary).toBe('A friendly greeting exchange.');
  });

  it('should return a persisted summary when available', async () => {
    (prisma.message.count as jest.Mock).mockResolvedValue(2);
    (prisma.conversationSummary.findUnique as jest.Mock).mockResolvedValue({
      summary: 'Persisted summary.',
    });

    global.fetch = jest.fn() as any;

    const result = await service.generateSummary('user-1', 'account-1', 'chat-1', 'en');

    expect(global.fetch).not.toHaveBeenCalled();
    expect(prisma.message.findMany).not.toHaveBeenCalled();
    expect(txClient.conversationSummary.create).not.toHaveBeenCalled();
    expect(result.summary).toBe('Persisted summary.');
  });

  it('should return generated summary when persistence fails', async () => {
    (prisma.message.count as jest.Mock).mockResolvedValue(2);
    (prisma.message.findMany as jest.Mock).mockResolvedValue([
      {
        senderName: 'Alice',
        content: 'Hi!',
        type: 'TEXT',
        timestamp: new Date('2026-01-01T10:00:00Z'),
        fromMe: false,
        Detection: null,
      },
      {
        senderName: 'Child',
        content: 'Hey, what\'s up?',
        type: 'TEXT',
        timestamp: new Date('2026-01-01T10:01:00Z'),
        fromMe: true,
        Detection: null,
      },
    ]);
    (prisma.conversationSummary.findUnique as jest.Mock).mockResolvedValue(null);
    (txClient.conversationSummary.create as jest.Mock).mockRejectedValue(new Error('DB write failed'));

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'A friendly greeting exchange.' } }],
      }),
    }) as any;

    const result = await service.generateSummary('user-1', 'account-1', 'chat-1', 'en');

    expect(txClient.conversationSummary.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          accountId: 'account-1',
          chatId: 'chat-1',
          language: 'en',
          messageCount: 2,
          summary: 'A friendly greeting exchange.',
        },
      }),
    );
    expect(result.summary).toBe('A friendly greeting exchange.');
  });

  it('should prune old snapshots keeping only the latest 3', async () => {
    (prisma.message.count as jest.Mock).mockResolvedValue(2);
    (prisma.message.findMany as jest.Mock).mockResolvedValue([
      {
        senderName: 'Alice',
        content: 'Hi!',
        type: 'TEXT',
        timestamp: new Date('2026-01-01T10:00:00Z'),
        fromMe: false,
        Detection: null,
      },
      {
        senderName: 'Child',
        content: 'Hey, what\'s up?',
        type: 'TEXT',
        timestamp: new Date('2026-01-01T10:01:00Z'),
        fromMe: true,
        Detection: null,
      },
    ]);
    (prisma.conversationSummary.findUnique as jest.Mock).mockResolvedValue(null);
    (txClient.conversationSummary.create as jest.Mock).mockResolvedValue({ id: 'summary-7' });
    (txClient.conversationSummary.findMany as jest.Mock).mockResolvedValue([
      { id: 'summary-7' },
      { id: 'summary-6' },
      { id: 'summary-5' },
    ]);
    (txClient.conversationSummary.deleteMany as jest.Mock).mockResolvedValue({ count: 3 });

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'A friendly greeting exchange.' } }],
      }),
    }) as any;

    await service.generateSummary('user-1', 'account-1', 'chat-1', 'en');

    expect(txClient.conversationSummary.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountId: 'account-1', chatId: 'chat-1', language: 'en' },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { id: true },
      }),
    );
    expect(txClient.conversationSummary.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          accountId: 'account-1',
          chatId: 'chat-1',
          language: 'en',
          id: expect.objectContaining({ notIn: ['summary-7', 'summary-6', 'summary-5'] }),
        }),
      }),
    );
  });

  it('should fall back to generating a summary when the database read fails', async () => {
    (prisma.message.count as jest.Mock).mockResolvedValue(2);
    (prisma.message.findMany as jest.Mock).mockResolvedValue([
      {
        senderName: 'Alice',
        content: 'Hi!',
        type: 'TEXT',
        timestamp: new Date('2026-01-01T10:00:00Z'),
        fromMe: false,
        Detection: null,
      },
      {
        senderName: 'Child',
        content: 'Hey, what\'s up?',
        type: 'TEXT',
        timestamp: new Date('2026-01-01T10:01:00Z'),
        fromMe: true,
        Detection: null,
      },
    ]);
    (prisma.conversationSummary.findUnique as jest.Mock).mockRejectedValue(new Error('DB read failed'));
    (txClient.conversationSummary.create as jest.Mock).mockResolvedValue({ id: 'summary-1' });
    (txClient.conversationSummary.findMany as jest.Mock).mockResolvedValue([{ id: 'summary-1' }]);
    (txClient.conversationSummary.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'A friendly greeting exchange.' } }],
      }),
    }) as any;

    const result = await service.generateSummary('user-1', 'account-1', 'chat-1', 'en');

    expect(global.fetch).toHaveBeenCalled();
    expect(txClient.conversationSummary.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          summary: 'A friendly greeting exchange.',
        }),
      }),
    );
    expect(result.summary).toBe('A friendly greeting exchange.');
  });

  it('should throw when no messages are found', async () => {
    (prisma.message.count as jest.Mock).mockResolvedValue(0);

    await expect(service.generateSummary('user-1', 'account-1', 'chat-1', 'en')).rejects.toThrow(
      'No messages found for this conversation',
    );
  });

  it('should throw when OPENROUTER_API_KEY is missing', async () => {
    (prisma.message.count as jest.Mock).mockResolvedValue(1);
    (prisma.message.findMany as jest.Mock).mockResolvedValue([
      {
        senderName: 'Alice',
        content: 'Hi!',
        type: 'TEXT',
        timestamp: new Date(),
        fromMe: false,
        Detection: null,
      },
    ]);
    (prisma.conversationSummary.findUnique as jest.Mock).mockResolvedValue(null);

    configService.get = jest.fn().mockReturnValue(undefined) as any;

    await expect(service.generateSummary('user-1', 'account-1', 'chat-1', 'en')).rejects.toThrow(
      'OPENROUTER_API_KEY is required',
    );
  });
});
