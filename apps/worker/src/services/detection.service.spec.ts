import { Test, TestingModule } from '@nestjs/testing';
import { DetectionService, CreateDetectionDto } from './detection.service';
import { PrismaService } from '../database/prisma.service';
import { HarmCategory } from '../shared/prisma-types';

describe('DetectionService', () => {
  let service: DetectionService;
  let prismaService: PrismaService;

  const mockDetection = {
    id: 'det-1',
    userId: 'user-1',
    accountId: 'account-1',
    messageId: 'msg-1',
    category: HarmCategory.SEXUAL_CONTENT,
    confidence: 0.85,
    reasoning: 'This content contains explicit material',
    contextMessages: '[{"id":"msg-2","content":"Previous message"}]',
    isForwarded: false,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
  };

  const mockPrismaService = {
    detection: {
      findUnique: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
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

  describe('createDetection', () => {
    it('should create a new detection successfully', async () => {
      mockPrismaService.detection.findUnique.mockResolvedValue(null);
      mockPrismaService.detection.create.mockResolvedValue(mockDetection);

      const createDto: CreateDetectionDto = {
        userId: 'user-1',
        accountId: 'account-1',
        messageId: 'msg-1',
        category: HarmCategory.SEXUAL_CONTENT,
        confidence: 0.85,
        reasoning: 'This content contains explicit material',
        contextMessages: [{ id: 'msg-2', content: 'Previous message' }],
      };

      const result = await service.createDetection(createDto);

      expect(prismaService.detection.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          category: HarmCategory.SEXUAL_CONTENT,
          confidence: 0.85,
          reasoning: 'This content contains explicit material',
          isForwarded: false,
        }),
      });
      expect(result.category).toBe(HarmCategory.SEXUAL_CONTENT);
      expect(result.confidence).toBe(0.85);
    });

    it('should return existing detection if already exists', async () => {
      mockPrismaService.detection.findUnique.mockResolvedValue(mockDetection);

      const createDto: CreateDetectionDto = {
        userId: 'user-1',
        accountId: 'account-1',
        messageId: 'msg-1',
        category: HarmCategory.HARASSMENT,
        confidence: 0.90,
        reasoning: 'Harassment detected',
        contextMessages: [],
      };

      const result = await service.createDetection(createDto);

      expect(prismaService.detection.create).not.toHaveBeenCalled();
      expect(prismaService.detection.findUnique).toHaveBeenCalledWith({
        where: { messageId: 'msg-1' },
      });
      expect(result).toEqual(mockDetection);
    });

    it('should serialize context messages', async () => {
      mockPrismaService.detection.findUnique.mockResolvedValue(null);
      mockPrismaService.detection.create.mockResolvedValue(mockDetection);

      const contextMessages = [
        { id: 'msg-2', content: 'First message' },
        { id: 'msg-3', content: 'Second message' },
      ];
      
      const createDto: CreateDetectionDto = {
        userId: 'user-1',
        accountId: 'account-1',
        messageId: 'msg-1',
        category: HarmCategory.SELF_HARM,
        confidence: 0.75,
        reasoning: 'Self-harm indicators',
        contextMessages,
      };

      await service.createDetection(createDto);

      const createCall = mockPrismaService.detection.create.mock.calls[0][0];
      expect(typeof createCall.data.contextMessages).toBe('string');
    });

    it('should handle different harm categories', async () => {
      mockPrismaService.detection.findUnique.mockResolvedValue(null);
      
      const categories = [
        HarmCategory.SEXUAL_CONTENT,
        HarmCategory.HARASSMENT,
        HarmCategory.HATE_SPEECH,
        HarmCategory.SELF_HARM,
        HarmCategory.THREATS_VIOLENCE,
      ];

      for (const category of categories) {
        const detection = { ...mockDetection, id: `det-${category}`, category };
        mockPrismaService.detection.create.mockResolvedValueOnce(detection);

        const createDto: CreateDetectionDto = {
          userId: 'user-1',
          accountId: 'account-1',
          messageId: `msg-${category}`,
          category,
          confidence: 0.80,
          reasoning: `${category} detected`,
          contextMessages: [],
        };

        const result = await service.createDetection(createDto);
        expect(result.category).toBe(category);
      }
    });

    it('should set isForwarded to false by default', async () => {
      mockPrismaService.detection.findUnique.mockResolvedValue(null);
      mockPrismaService.detection.create.mockResolvedValue(mockDetection);

      const createDto: CreateDetectionDto = {
        userId: 'user-1',
        accountId: 'account-1',
        messageId: 'msg-1',
        category: HarmCategory.THREATS_VIOLENCE,
        confidence: 0.90,
        reasoning: 'Violent content',
        contextMessages: [],
      };

      const result = await service.createDetection(createDto);

      expect(result.isForwarded).toBe(false);
    });
  });
});
