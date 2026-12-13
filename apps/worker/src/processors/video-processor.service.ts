import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessageService } from '../services/message.service';
import { VisionService, VisionAnalysisResult } from '../services/vision.service';
import { SttService } from '../services/stt.service';
import { LLMService } from '../services/llm.service';
import { AnalysisResult } from '../services/api-error-handler.service';
import { MessageDeletionService } from '../services/message-deletion.service';
import { DetectionFilterService } from '../services/detection-filter.service';
import { MediaDownloadService } from '../services/media-download.service';
import { FrameExtractionService } from '../services/frame-extraction.service';
import { SqliteQueueService } from '../database/sqlite-queue.service';
import { isBudgetExceededError } from '../services/budget-guard.service';
import { HarmCategory } from '../shared/prisma-types';
import * as fs from 'fs/promises';
import * as path from 'path';
import { BaseProcessorService, QueueMessage, BatchProcessingOptions } from './base-processor.service';

@Injectable()
export class VideoProcessorService extends BaseProcessorService {
  private readonly tempVideoDir: string;
  private readonly tempFramesDir: string;

  // Category severity for combining the frame verdict with the audio verdict
  // (most severe wins). Mirrors the harm taxonomy used elsewhere.
  private static readonly SEVERITY_ORDER: Record<string, number> = {
    THREATS_VIOLENCE: 5,
    SELF_HARM: 4,
    SEXUAL_CONTENT: 3,
    HARASSMENT: 2,
    HATE_SPEECH: 1,
    PROFANITY: 1,
    RUDE_DISRESPECTFUL: 1,
    POLL: 0,
  };

  constructor(
    configService: ConfigService,
    sqliteQueue: SqliteQueueService,
    private messageService: MessageService,
    private visionService: VisionService,
    private sttService: SttService,
    private llmService: LLMService,
    private messageDeletionService: MessageDeletionService,
    private detectionFilterService: DetectionFilterService,
    private mediaDownloadService: MediaDownloadService,
    private frameExtractionService: FrameExtractionService,
  ) {
    super(configService, sqliteQueue, VideoProcessorService.name);

    // Setup temp directories for video files and frames
    this.tempVideoDir = path.join(process.cwd(), 'temp', 'video');
    this.tempFramesDir = path.join(process.cwd(), 'temp', 'video-frames');
  }

  async onModuleInit() {
    // Create temp directories
    try {
      await fs.mkdir(this.tempVideoDir, { recursive: true });
      await fs.mkdir(this.tempFramesDir, { recursive: true });
      this.logger.debug(`Temp directories created: ${this.tempVideoDir}, ${this.tempFramesDir}`);
    } catch (error) {
      this.logger.error(`Failed to create temp directories: ${error.message}`, error.stack);
    }

    // Call base class initialization
    await super.onModuleInit();
  }

  protected getQueueName(): string {
    return 'video-analysis';
  }

  protected getProcessorName(): string {
    return 'Video message processor';
  }

  protected getBatchOptions(): BatchProcessingOptions {
    return {
      batchSize: 1, // Process one video at a time to manage resources
      pollingIntervalSeconds: 5,
      maxBackoffSeconds: 60,
    };
  }

  protected async processSingleMessage(data: QueueMessage): Promise<void> {
    const { messageId } = data;
    let tempVideoPath: string | null = null;
    let tempAudioPath: string | null = null;
    let extractedFrames: string[] = [];
    let detectionCreated = false;

    try {
      // Get message from database
      const messageData = await this.messageService.getMessageWithContext(messageId);
      if (!messageData) {
        this.logger.warn(`Message ${messageId} not found in database`);
        return;
      }

      const { message, contextMessages } = messageData;

      this.logger.log(`🔍 Processing VIDEO message: ${messageId}`);

      // Skip if already analyzed
      if (message.isAnalyzed) {
        this.logger.debug(`Message ${messageId} already analyzed`);
        return;
      }

      // Skip if no media URL
      if (!message.mediaUrl) {
        this.logger.warn(`Message ${messageId} has no media URL`);
        await this.messageService.markAsAnalyzed(messageId);
        return;
      }

      // Download video file
      tempVideoPath = await this.mediaDownloadService.downloadMedia({
        url: message.mediaUrl,
        messageId,
        tempDir: this.tempVideoDir,
        defaultExtension: '.mp4',
        mediaType: 'video',
        extractExtension: true,
      });

      if (!tempVideoPath) {
        throw new Error('Failed to download video file');
      }

      this.logger.debug(`Video downloaded to: ${tempVideoPath}`);

      // Extract frames from video
      const { framePaths, duration, frameCount } = await this.frameExtractionService.extractFrames({
        videoPath: tempVideoPath,
        outputDir: this.tempFramesDir,
      });

      extractedFrames = framePaths;

      if (frameCount === 0) {
        throw new Error(`No frames extracted from video ${messageId} (duration: ${duration}s)`);
      }

      this.logger.log(`Extracted ${frameCount} frames from video (duration: ${duration.toFixed(2)}s)`);

      // Analyze ALL frames in ONE multimodal request so the model can reason
      // about them temporally (accuracy plan P2) instead of judging each frame
      // blind. One call, not N.
      const frameResult = await this.visionService.analyzeVideoFrames(
        framePaths,
        contextMessages,
        message.accountId,
        data.language,
      );

      // Analyze the audio track too — a video's harm is frequently in the
      // speech, which the frame path never sees. Extraction is a cheap
      // audio-only ffmpeg pass; transcription/analysis is offloaded to the
      // proxy. Failures here must not sink the whole video (we still have the
      // frame verdict) — but budget exhaustion propagates to mark-as-failed.
      let audioResult: AnalysisResult | null = null;
      try {
        tempAudioPath = await this.frameExtractionService.extractAudioTrack(
          tempVideoPath,
          this.tempVideoDir,
        );
        if (tempAudioPath) {
          const transcription = await this.sttService.transcribeAudio(
            tempAudioPath,
            message.accountId,
          );
          if (transcription && transcription.trim().length > 0) {
            audioResult = await this.llmService.analyzeText(
              transcription,
              contextMessages,
              message.accountId,
            );
          }
        }
      } catch (audioError: any) {
        if (isBudgetExceededError(audioError)) {
          throw audioError;
        }
        this.logger.warn(
          `Video audio analysis failed for ${messageId}, continuing with frames only: ${audioError.message}`,
        );
      }

      // Combine: the most severe of the frame verdict and the audio verdict.
      const finalResult = this.combineVerdicts(frameResult, audioResult, frameCount);

      if (finalResult) {
        this.logger.log(
          `Video analysis complete: ${finalResult.category} (confidence: ${finalResult.confidence}%, source: ${finalResult.source})`,
        );

        const { detectionCreated: created } = await this.detectionFilterService.processAnalysis(
          {
            category: finalResult.category,
            confidence: finalResult.confidence,
            reasoning: finalResult.reasoning,
          },
          { id: message.id, userId: message.userId, accountId: message.accountId },
          contextMessages,
          'video',
        );
        detectionCreated = created;
      } else {
        this.logger.log(`Video analysis complete: No harmful content detected`);
      }

      // Mark as analyzed
      await this.messageService.markAsAnalyzed(messageId);

      // Delete if non-harmful and privacy mode is enabled
      await this.messageDeletionService.deleteIfNonHarmful(messageId, detectionCreated);

      this.logger.log(`✅ Completed VIDEO message analysis: ${messageId}`);
    } catch (error) {
      if (isBudgetExceededError(error)) {
        this.logger.warn(`Video message ${messageId} failed: budget_exceeded`);
        await this.messageService.markAsFailed(messageId, 'budget_exceeded');
        return;
      }

      if (error.message && error.message.includes('Video duration')) {
        this.logger.warn(`Video message ${messageId} failed: video_too_long (${error.message})`);
        await this.messageService.markAsFailed(messageId, 'video_too_long');
        return;
      }

      this.logger.error(
        `Failed to process video message ${messageId}: ${error.message}`,
        error.stack,
      );

      // Handle Rate Limits and Quota Exceeded
      if (error.status === 429 || (error.message && error.message.includes('429'))) {
        if (error.message && error.message.toLowerCase().includes('quota')) {
          this.logger.error('OpenAI Quota Exceeded. Job will be retried.');
          throw new Error('Quota exceeded - will retry');
        } else {
          this.logger.warn('OpenAI Rate Limit. Job will be retried.');
          throw new Error('Rate limited - will retry');
        }
      }

      // For other errors, throw to trigger retry
      throw error;
    } finally {
      // Clean up temp video file
      if (tempVideoPath) {
        try {
          await fs.unlink(tempVideoPath);
          this.logger.debug(`Cleaned up temp video file: ${tempVideoPath}`);
        } catch (error) {
          this.logger.warn(`Failed to clean up temp video file ${tempVideoPath}: ${error.message}`);
        }
      }

      // Clean up extracted audio track
      if (tempAudioPath) {
        try {
          await fs.unlink(tempAudioPath);
          this.logger.debug(`Cleaned up temp audio file: ${tempAudioPath}`);
        } catch (error) {
          this.logger.warn(`Failed to clean up temp audio file ${tempAudioPath}: ${error.message}`);
        }
      }

      // Clean up extracted frames
      for (const framePath of extractedFrames) {
        try {
          await fs.unlink(framePath);
          this.logger.debug(`Cleaned up frame: ${framePath}`);
        } catch (error) {
          this.logger.warn(`Failed to clean up frame ${framePath}: ${error.message}`);
        }
      }
    }
  }

  /**
   * Combine the whole-clip frame verdict with the audio-track verdict, picking
   * the most severe (ties broken by confidence). Returns null when neither
   * flagged anything. The reasoning is prefixed with the winning source so the
   * parent-facing detection says whether the concern was visual or spoken.
   */
  private combineVerdicts(
    frame: VisionAnalysisResult,
    audio: AnalysisResult | null,
    frameCount: number,
  ): { category: HarmCategory; confidence: number; reasoning: string; source: string } | null {
    const candidates: Array<{
      category: HarmCategory;
      confidence: number;
      reasoning: string;
      source: string;
    }> = [];

    if (frame.category) {
      const where = frame.frameIndex ? `frame ${frame.frameIndex}/${frameCount}` : 'frames';
      candidates.push({
        category: frame.category,
        confidence: frame.confidence,
        reasoning: `Video ${where}: ${frame.reasoning}`,
        source: where,
      });
    }
    if (audio?.category) {
      candidates.push({
        category: audio.category,
        confidence: audio.confidence,
        reasoning: `Video audio track: ${audio.reasoning}`,
        source: 'audio track',
      });
    }
    if (candidates.length === 0) {
      return null;
    }

    candidates.sort((a, b) => {
      const sevA = VideoProcessorService.SEVERITY_ORDER[a.category] ?? 0;
      const sevB = VideoProcessorService.SEVERITY_ORDER[b.category] ?? 0;
      return sevA !== sevB ? sevB - sevA : b.confidence - a.confidence;
    });

    return candidates[0];
  }
}
