import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { VideoProcessorService } from './video-processor.service';
import { MessageService } from '../services/message.service';
import { VisionService } from '../services/vision.service';
import { SttService } from '../services/stt.service';
import { LLMService } from '../services/llm.service';
import { MessageDeletionService } from '../services/message-deletion.service';
import { DetectionFilterService } from '../services/detection-filter.service';
import { MediaDownloadService } from '../services/media-download.service';
import { FrameExtractionService } from '../services/frame-extraction.service';
import { SqliteQueueService } from '../database/sqlite-queue.service';
import { BudgetExceededError } from '../services/budget-guard.service';
import { MessageType, HarmCategory } from '../shared/prisma-types';
import * as fs from 'fs/promises';

jest.mock('fs/promises', () => ({
  mkdir: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
}));

describe('VideoProcessorService', () => {
  let service: VideoProcessorService;
  let mockConfigService: jest.Mocked<ConfigService>;
  let mockMessageService: jest.Mocked<Partial<MessageService>>;
  let mockVisionService: jest.Mocked<Partial<VisionService>>;
  let mockSttService: jest.Mocked<Partial<SttService>>;
  let mockLlmService: jest.Mocked<Partial<LLMService>>;
  let mockMessageDeletionService: jest.Mocked<Partial<MessageDeletionService>>;
  let mockDetectionFilterService: jest.Mocked<Partial<DetectionFilterService>>;
  let mockMediaDownloadService: jest.Mocked<Partial<MediaDownloadService>>;
  let mockFrameExtractionService: jest.Mocked<Partial<FrameExtractionService>>;
  let mockSqliteQueue: jest.Mocked<Partial<SqliteQueueService>>;

  const mockMessage: any = {
    id: 'msg-123',
    accountId: 'account-1',
    userId: 'user-1',
    mediaUrl: 'https://example.com/video.mp4',
    type: MessageType.VIDEO,
    isAnalyzed: false,
    timestamp: new Date(),
  };

  const mockContextMessages: any[] = [
    { id: 'msg-122', content: 'Previous message', senderName: 'Alice', timestamp: new Date(), type: 'text' },
  ];

  const safeFrameVerdict = { category: null, confidence: 0, reasoning: 'Safe', frameIndex: undefined };

  beforeEach(async () => {
    jest.clearAllMocks();

    mockConfigService = { get: jest.fn(() => undefined) } as any;
    mockMessageService = {
      getMessageWithContext: jest.fn(),
      markAsAnalyzed: jest.fn(),
      markAsFailed: jest.fn(),
    } as any;
    mockVisionService = { analyzeVideoFrames: jest.fn().mockResolvedValue(safeFrameVerdict) } as any;
    mockSttService = { transcribeAudio: jest.fn() } as any;
    mockLlmService = { analyzeText: jest.fn() } as any;
    mockMessageDeletionService = { deleteIfNonHarmful: jest.fn() } as any;
    mockDetectionFilterService = {
      processAnalysis: jest.fn().mockResolvedValue({ detectionCreated: false }),
    } as any;
    mockMediaDownloadService = { downloadMedia: jest.fn().mockResolvedValue('/tmp/video.mp4') } as any;
    mockFrameExtractionService = {
      extractFrames: jest.fn().mockResolvedValue({
        framePaths: ['/tmp/f1.jpg', '/tmp/f2.jpg'],
        duration: 30,
        frameCount: 2,
      }),
      // Default: no audio stream → frame-only path, no STT mocks required.
      extractAudioTrack: jest.fn().mockResolvedValue(null),
    } as any;
    mockSqliteQueue = { fetchBatch: jest.fn().mockReturnValue([]), retry: jest.fn() } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VideoProcessorService,
        { provide: ConfigService, useValue: mockConfigService },
        { provide: MessageService, useValue: mockMessageService },
        { provide: VisionService, useValue: mockVisionService },
        { provide: SttService, useValue: mockSttService },
        { provide: LLMService, useValue: mockLlmService },
        { provide: MessageDeletionService, useValue: mockMessageDeletionService },
        { provide: DetectionFilterService, useValue: mockDetectionFilterService },
        { provide: MediaDownloadService, useValue: mockMediaDownloadService },
        { provide: FrameExtractionService, useValue: mockFrameExtractionService },
        { provide: SqliteQueueService, useValue: mockSqliteQueue },
      ],
    }).compile();

    service = module.get<VideoProcessorService>(VideoProcessorService);
    await service.onModuleInit();
  });

  const withMessage = (overrides: any = {}) =>
    mockMessageService.getMessageWithContext!.mockResolvedValue({
      message: { ...mockMessage, ...overrides },
      contextMessages: mockContextMessages,
    } as any);

  describe('Input validation', () => {
    it('returns early when the message is not found', async () => {
      mockMessageService.getMessageWithContext!.mockResolvedValue(null as any);
      await (service as any).processSingleMessage({ messageId: 'msg-123' });
      expect(mockFrameExtractionService.extractFrames).not.toHaveBeenCalled();
    });

    it('returns early when already analyzed', async () => {
      withMessage({ isAnalyzed: true });
      await (service as any).processSingleMessage({ messageId: 'msg-123' });
      expect(mockFrameExtractionService.extractFrames).not.toHaveBeenCalled();
    });

    it('marks analyzed and skips download when no mediaUrl', async () => {
      withMessage({ mediaUrl: null });
      await (service as any).processSingleMessage({ messageId: 'msg-123' });
      expect(mockMessageService.markAsAnalyzed).toHaveBeenCalledWith('msg-123');
      expect(mockMediaDownloadService.downloadMedia).not.toHaveBeenCalled();
    });

    it('throws on failed download (triggers retry)', async () => {
      withMessage();
      mockMediaDownloadService.downloadMedia!.mockResolvedValue(null as any);
      await expect((service as any).processSingleMessage({ messageId: 'msg-123' })).rejects.toThrow(
        'Failed to download video file',
      );
    });

    it('throws when 0 frames are extracted', async () => {
      withMessage();
      mockFrameExtractionService.extractFrames!.mockResolvedValue({ framePaths: [], duration: 5, frameCount: 0 });
      await expect((service as any).processSingleMessage({ messageId: 'msg-123' })).rejects.toThrow(
        'No frames extracted from video msg-123',
      );
      expect(mockVisionService.analyzeVideoFrames).not.toHaveBeenCalled();
    });
  });

  describe('Single multi-frame analysis', () => {
    beforeEach(() => withMessage());

    it('sends ALL frames to analyzeVideoFrames in ONE call', async () => {
      await (service as any).processSingleMessage({ messageId: 'msg-123' });
      expect(mockVisionService.analyzeVideoFrames).toHaveBeenCalledTimes(1);
      expect(mockVisionService.analyzeVideoFrames).toHaveBeenCalledWith(
        ['/tmp/f1.jpg', '/tmp/f2.jpg'],
        mockContextMessages,
        'account-1',
        undefined,
      );
    });

    it('creates a detection from a flagged frame verdict, citing the frame', async () => {
      mockVisionService.analyzeVideoFrames!.mockResolvedValue({
        category: HarmCategory.THREATS_VIOLENCE,
        confidence: 80,
        reasoning: 'weapon shown',
        frameIndex: 2,
      });
      await (service as any).processSingleMessage({ messageId: 'msg-123' });
      expect(mockDetectionFilterService.processAnalysis).toHaveBeenCalledWith(
        expect.objectContaining({
          category: HarmCategory.THREATS_VIOLENCE,
          confidence: 80,
          reasoning: expect.stringContaining('frame 2/2'),
        }),
        { id: 'msg-123', userId: 'user-1', accountId: 'account-1' },
        mockContextMessages,
        'video',
      );
    });

    it('creates no detection when the clip is safe', async () => {
      await (service as any).processSingleMessage({ messageId: 'msg-123' });
      expect(mockDetectionFilterService.processAnalysis).not.toHaveBeenCalled();
      expect(mockMessageService.markAsAnalyzed).toHaveBeenCalledWith('msg-123');
    });
  });

  describe('Audio-track analysis', () => {
    beforeEach(() => withMessage());

    it('transcribes and analyzes the audio track when present', async () => {
      mockFrameExtractionService.extractAudioTrack!.mockResolvedValue('/tmp/video_audio.m4a');
      mockSttService.transcribeAudio!.mockResolvedValue('I will hurt you after school');
      mockLlmService.analyzeText!.mockResolvedValue({
        category: HarmCategory.THREATS_VIOLENCE,
        confidence: 88,
        reasoning: 'spoken threat',
      });

      await (service as any).processSingleMessage({ messageId: 'msg-123' });

      expect(mockSttService.transcribeAudio).toHaveBeenCalledWith('/tmp/video_audio.m4a', 'account-1');
      expect(mockLlmService.analyzeText).toHaveBeenCalledWith(
        'I will hurt you after school',
        mockContextMessages,
        'account-1',
      );
    });

    it('picks the MOST SEVERE of frame vs audio verdicts (audio wins here)', async () => {
      mockVisionService.analyzeVideoFrames!.mockResolvedValue({
        category: HarmCategory.PROFANITY,
        confidence: 90,
        reasoning: 'caption',
        frameIndex: 1,
      });
      mockFrameExtractionService.extractAudioTrack!.mockResolvedValue('/tmp/a.m4a');
      mockSttService.transcribeAudio!.mockResolvedValue('threatening words');
      mockLlmService.analyzeText!.mockResolvedValue({
        category: HarmCategory.THREATS_VIOLENCE,
        confidence: 60,
        reasoning: 'spoken threat',
      });

      await (service as any).processSingleMessage({ messageId: 'msg-123' });

      expect(mockDetectionFilterService.processAnalysis).toHaveBeenCalledWith(
        expect.objectContaining({
          category: HarmCategory.THREATS_VIOLENCE,
          reasoning: expect.stringContaining('audio track'),
        }),
        expect.anything(),
        expect.anything(),
        'video',
      );
    });

    it('continues with the frame verdict when audio analysis fails', async () => {
      mockVisionService.analyzeVideoFrames!.mockResolvedValue({
        category: HarmCategory.SEXUAL_CONTENT,
        confidence: 85,
        reasoning: 'frame',
        frameIndex: 1,
      });
      mockFrameExtractionService.extractAudioTrack!.mockRejectedValue(new Error('ffmpeg audio fail'));

      await (service as any).processSingleMessage({ messageId: 'msg-123' });

      expect(mockDetectionFilterService.processAnalysis).toHaveBeenCalledWith(
        expect.objectContaining({ category: HarmCategory.SEXUAL_CONTENT }),
        expect.anything(),
        expect.anything(),
        'video',
      );
    });

    it('propagates a budget-exceeded error from audio analysis (marks failed)', async () => {
      mockFrameExtractionService.extractAudioTrack!.mockResolvedValue('/tmp/a.m4a');
      mockSttService.transcribeAudio!.mockRejectedValue(new BudgetExceededError());

      await (service as any).processSingleMessage({ messageId: 'msg-123' });

      expect(mockMessageService.markAsFailed).toHaveBeenCalledWith('msg-123', 'budget_exceeded');
    });
  });

  describe('Cleanup', () => {
    beforeEach(() => withMessage());

    it('deletes the temp video, frames, and audio track', async () => {
      mockFrameExtractionService.extractAudioTrack!.mockResolvedValue('/tmp/video_audio.m4a');
      mockSttService.transcribeAudio!.mockResolvedValue('');

      await (service as any).processSingleMessage({ messageId: 'msg-123' });

      expect(fs.unlink).toHaveBeenCalledWith('/tmp/video.mp4');
      expect(fs.unlink).toHaveBeenCalledWith('/tmp/f1.jpg');
      expect(fs.unlink).toHaveBeenCalledWith('/tmp/f2.jpg');
      expect(fs.unlink).toHaveBeenCalledWith('/tmp/video_audio.m4a');
    });

    it('runs cleanup even when analysis throws', async () => {
      mockVisionService.analyzeVideoFrames!.mockRejectedValue(new Error('vision down'));
      await expect((service as any).processSingleMessage({ messageId: 'msg-123' })).rejects.toThrow('vision down');
      expect(fs.unlink).toHaveBeenCalledWith('/tmp/video.mp4');
      expect(fs.unlink).toHaveBeenCalledWith('/tmp/f1.jpg');
    });
  });

  describe('Terminal failures', () => {
    beforeEach(withMessage);

    it('marks the message as failed when duration exceeds the limit', async () => {
      mockFrameExtractionService.extractFrames!.mockRejectedValue(
        new Error('Video duration 491.25s exceeds maximum 300s'),
      );

      await (service as any).processSingleMessage({ messageId: 'msg-123' });

      expect(mockMessageService.markAsFailed).toHaveBeenCalledWith('msg-123', 'video_too_long');
      expect(mockMessageService.markAsAnalyzed).not.toHaveBeenCalled();
    });

    it('still retries when the file size exceeds the limit', async () => {
      mockFrameExtractionService.extractFrames!.mockRejectedValue(
        new Error('Video file size 75.50MB exceeds maximum 50MB'),
      );

      await expect((service as any).processSingleMessage({ messageId: 'msg-123' })).rejects.toThrow(
        'Video file size 75.50MB exceeds maximum 50MB',
      );

      expect(mockMessageService.markAsFailed).not.toHaveBeenCalled();
    });
  });

  describe('Configuration', () => {
    it('uses the video-analysis queue and batch size 1', () => {
      expect((service as any).getQueueName()).toBe('video-analysis');
      expect((service as any).getBatchOptions()).toEqual({
        batchSize: 1,
        pollingIntervalSeconds: 5,
        maxBackoffSeconds: 60,
      });
    });

    it('reports the processor name', () => {
      expect((service as any).getProcessorName()).toBe('Video message processor');
    });
  });
});
