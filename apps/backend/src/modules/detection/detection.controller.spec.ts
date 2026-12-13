import { NotFoundException, BadRequestException } from '@nestjs/common';
import { DetectionController } from './detection.controller';
import { DetectionService } from './detection.service';
import { WhatsAppAccountService } from '../accounts/account.service';

describe('DetectionController', () => {
  let controller: DetectionController;
  let detectionService: jest.Mocked<DetectionService>;
  let accountService: jest.Mocked<WhatsAppAccountService>;

  const mockUser = { userId: 'user-1' };
  const mockDetection = {
    id: 'detection-1',
    userId: 'user-1',
    accountId: 'account-1',
    messageId: 'msg-1',
    category: 'SEXUAL_CONTENT',
    confidence: 85,
    reasoning: 'Explicit content detected',
    userFeedback: null,
    createdAt: new Date('2024-01-15'),
    Message: {
      id: 'msg-1',
      chatId: 'chat-1',
      senderId: 'sender-1',
      senderName: 'John Doe',
      chatName: 'Private Chat',
      timestamp: new Date('2024-01-15'),
      type: 'text',
      content: 'Test message',
    },
  };

  beforeEach(() => {
    detectionService = {
      getDetections: jest.fn(),
      getDetectionById: jest.fn(),
      getAnalytics: jest.fn(),
      updateFeedback: jest.fn(),
    } as unknown as jest.Mocked<DetectionService>;

    accountService = {
      validateOwnership: jest.fn(),
    } as unknown as jest.Mocked<WhatsAppAccountService>;

    controller = new DetectionController(detectionService, accountService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('updateFeedback', () => {
    it('should update feedback without account header', async () => {
      detectionService.updateFeedback.mockResolvedValue({
        ...mockDetection,
        userFeedback: 'CORRECT',
      } as any);

      const result = await controller.updateFeedback(mockUser, 'detection-1', {
        feedback: 'CORRECT',
      } as any);

      expect(result.userFeedback).toBe('CORRECT');
      expect(accountService.validateOwnership).not.toHaveBeenCalled();
      expect(detectionService.updateFeedback).toHaveBeenCalledWith(
        'user-1',
        'detection-1',
        'CORRECT',
      );
    });

    it('should validate account ownership when account header is provided', async () => {
      detectionService.updateFeedback.mockResolvedValue({
        ...mockDetection,
        userFeedback: 'FALSE_POSITIVE',
      } as any);

      await controller.updateFeedback(
        mockUser,
        'detection-1',
        { feedback: 'FALSE_POSITIVE' } as any,
        'account-1',
      );

      expect(accountService.validateOwnership).toHaveBeenCalledWith('user-1', 'account-1');
      expect(detectionService.updateFeedback).toHaveBeenCalledWith(
        'user-1',
        'detection-1',
        'FALSE_POSITIVE',
      );
    });

    it('should propagate NotFoundException from service', async () => {
      detectionService.updateFeedback.mockRejectedValue(new NotFoundException('Detection not found'));

      await expect(
        controller.updateFeedback(mockUser, 'detection-1', { feedback: 'CORRECT' } as any),
      ).rejects.toThrow(NotFoundException);
    });

    it('should propagate BadRequestException from service', async () => {
      detectionService.updateFeedback.mockRejectedValue(
        new BadRequestException('Invalid feedback value'),
      );

      await expect(
        controller.updateFeedback(mockUser, 'detection-1', { feedback: 'MAYBE' } as any),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
