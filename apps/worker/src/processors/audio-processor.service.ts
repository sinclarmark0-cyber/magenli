import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessageService } from '../services/message.service';
import { SttService } from '../services/stt.service';
import { LLMService } from '../services/llm.service';
import { AudioEscalationService } from '../services/audio-escalation.service';
import { MessageDeletionService } from '../services/message-deletion.service';
import { DetectionFilterService } from '../services/detection-filter.service';
import { MediaDownloadService } from '../services/media-download.service';
import { SqliteQueueService } from '../database/sqlite-queue.service';
import { isBudgetExceededError } from '../services/budget-guard.service';
import * as fs from 'fs/promises';
import * as path from 'path';
import { BaseProcessorService, QueueMessage, BatchProcessingOptions } from './base-processor.service';

@Injectable()
export class AudioProcessorService extends BaseProcessorService {
  private readonly tempDir: string;

  constructor(
    configService: ConfigService,
    sqliteQueue: SqliteQueueService,
    private messageService: MessageService,
    private sttService: SttService,
    private llmService: LLMService,
    private audioEscalationService: AudioEscalationService,
    private messageDeletionService: MessageDeletionService,
    private detectionFilterService: DetectionFilterService,
    private mediaDownloadService: MediaDownloadService,
  ) {
    super(configService, sqliteQueue, AudioProcessorService.name);

    // Setup temp directory for audio files
    this.tempDir = path.join(process.cwd(), 'temp', 'audio');
  }

  async onModuleInit() {
    // Create temp directory
    try {
      await fs.mkdir(this.tempDir, { recursive: true });
      this.logger.debug(`Temp directory created at: ${this.tempDir}`);
    } catch (error) {
      this.logger.error(`Failed to create temp directory: ${error.message}`, error.stack);
    }

    // Call base class initialization (handles pg-boss setup and worker registration)
    await super.onModuleInit();
  }

  protected getQueueName(): string {
    return 'audio-analysis';
  }

  protected getProcessorName(): string {
    return 'Audio message processor';
  }

  protected getBatchOptions(): BatchProcessingOptions {
    return {
      batchSize: 3,
      pollingIntervalSeconds: 2,
    };
  }

  protected async processSingleMessage(data: QueueMessage): Promise<void> {
    const { messageId } = data;
    let tempFilePath: string | null = null;
    let detectionCreated = false;

    try {
      // Get message from database
      const messageData = await this.messageService.getMessageWithContext(messageId);
      if (!messageData) {
        this.logger.warn(`Message ${messageId} not found in database`);
        return; // Job completes successfully (message doesn't exist)
      }

      const { message, contextMessages } = messageData;

      this.logger.log(`🔍 Processing AUDIO message: ${messageId}`);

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

      // Download audio file
      tempFilePath = await this.mediaDownloadService.downloadMedia({
        url: message.mediaUrl,
        messageId,
        tempDir: this.tempDir,
        defaultExtension: '.ogg',
        mediaType: 'audio',
      });
      if (!tempFilePath) {
        throw new Error('Failed to download audio file');
      }

      // Transcribe via Soniox directly; language hints come from SONIOX_LANGUAGE_HINTS.
      const transcription = await this.sttService.transcribeAudio(tempFilePath, message.accountId);

      // Check if transcription is empty (silent/empty audio)
      if (!transcription || transcription.trim().length === 0) {
        this.logger.log(`Empty audio detected for message ${messageId}, marking as analyzed`);
        await this.messageService.updateWithTranscription(messageId, '[Empty audio]');
        await this.messageService.markAsAnalyzed(messageId);
        return;
      }

      // Store transcription in message content field
      await this.messageService.updateWithTranscription(messageId, transcription);

      this.logger.debug(`Successfully transcribed audio message ${messageId}`);

      // Analyze transcription for harmful content
      // Note: We reuse the original message and contextMessages - no re-fetch needed
      // since userId, accountId, and context don't change after transcription update
      if (transcription && transcription.trim().length > 0) {
        let analysis = await this.llmService.analyzeText(transcription, contextMessages, message.accountId);

        // Voice tone escalation (accuracy plan P2): a borderline transcript
        // verdict gets re-judged against the RAW audio so vocal tone (crying,
        // screaming, sarcasm) is recovered. No-op unless enabled; fails open.
        analysis = await this.audioEscalationService.maybeEscalate(
          analysis,
          tempFilePath,
          message.accountId,
          data.language,
        );

        // Process analysis and create detection if filters pass
        const { detectionCreated: created } = await this.detectionFilterService.processAnalysis(
          analysis,
          { id: message.id, userId: message.userId, accountId: message.accountId },
          contextMessages,
          'audio',
        );
        detectionCreated = created;
      }

      // Mark as analyzed (transcription + analysis complete)
      await this.messageService.markAsAnalyzed(messageId);

      // Delete if non-harmful and privacy mode is enabled
      await this.messageDeletionService.deleteIfNonHarmful(messageId, detectionCreated);

      this.logger.log(`✅ Completed AUDIO message analysis: ${messageId}`);
    } catch (error) {
      // OpenRouter budget exhausted: fail this message permanently, don't retry.
      if (isBudgetExceededError(error)) {
        this.logger.warn(`Audio message ${messageId} failed: budget_exceeded`);
        await this.messageService.markAsFailed(messageId, 'budget_exceeded');
        return;
      }

      this.logger.error(
        `Failed to process audio message ${messageId}: ${error.message}`,
        error.stack,
      );

      // Handle STT API errors - mark as failed and don't retry
      if (error.message && (error.message.includes('STT API error') || error.message.includes('Soniox API error') || error.message.includes('audio file exceeds'))) {
        this.logger.error(
          `STT error for message ${messageId}: ${error.message}. Marking as failed.`,
        );

        // Mark message as failed in database
        await this.messageService.markAsFailed(messageId, error.message);

        // Don't throw - job completes (won't retry)
        return;
      }

      // Handle Rate Limits and Quota Exceeded
      if (error.status === 429 || (error.message && error.message.includes('429'))) {
        if (error.message && error.message.toLowerCase().includes('quota')) {
          this.logger.error('STT provider quota exceeded. Job will be retried.');
          throw new Error('Quota exceeded - will retry');
        } else {
          this.logger.warn('STT provider rate limit. Job will be retried.');
          throw new Error('Rate limited - will retry');
        }
      }

      // For other errors, throw to trigger retry
      throw error;
    } finally {
      // Clean up temp file
      if (tempFilePath) {
        try {
          await fs.unlink(tempFilePath);
          this.logger.debug(`Cleaned up temp file: ${tempFilePath}`);
        } catch (error) {
          this.logger.warn(`Failed to clean up temp file ${tempFilePath}: ${error.message}`);
        }
      }
    }
  }
}
