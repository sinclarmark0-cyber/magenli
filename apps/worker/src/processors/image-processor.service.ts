import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessageService } from '../services/message.service';
import { VisionService } from '../services/vision.service';
import { MessageDeletionService } from '../services/message-deletion.service';
import { DetectionFilterService } from '../services/detection-filter.service';
import { MediaDownloadService } from '../services/media-download.service';
import { MediaVerdictCacheService } from '../services/media-verdict-cache.service';
import { PROMPT_VERSIONS } from '../services/prompt-generator.service';
import { SqliteQueueService } from '../database/sqlite-queue.service';
import { isBudgetExceededError } from '../services/budget-guard.service';
import { MessageType } from '../shared/prisma-types';
import * as fs from 'fs/promises';
import * as path from 'path';
import { BaseProcessorService, QueueMessage, BatchProcessingOptions } from './base-processor.service';

@Injectable()
export class ImageProcessorService extends BaseProcessorService {
  private readonly tempDir: string;

  constructor(
    configService: ConfigService,
    sqliteQueue: SqliteQueueService,
    private messageService: MessageService,
    private visionService: VisionService,
    private messageDeletionService: MessageDeletionService,
    private detectionFilterService: DetectionFilterService,
    private mediaDownloadService: MediaDownloadService,
    private mediaVerdictCache: MediaVerdictCacheService,
  ) {
    super(configService, sqliteQueue, ImageProcessorService.name);

    // Setup temp directory for image files
    this.tempDir = path.join(process.cwd(), 'temp', 'images');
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
    return 'image-analysis';
  }

  protected getProcessorName(): string {
    return 'Image message processor';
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

      const isSticker = message.type === MessageType.STICKER;
      const mediaTypeLabel = isSticker ? 'STICKER' : 'IMAGE';
      this.logger.log(`🔍 Processing ${mediaTypeLabel} message: ${messageId}`);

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

      // Download image file
      tempFilePath = await this.mediaDownloadService.downloadMedia({
        url: message.mediaUrl,
        messageId,
        tempDir: this.tempDir,
        defaultExtension: '.jpg',
        mediaType: 'image',
        extractExtension: true,
      });
      if (!tempFilePath) {
        throw new Error('Failed to download image file');
      }

      // Exact-bytes verdict cache (accuracy plan P2): re-forwarded memes and
      // stickers are byte-identical, so reuse the prior verdict instead of
      // paying the vision model again. Hashing streams the file — no decode.
      const contentHash = await this.mediaVerdictCache.hashFile(tempFilePath);
      const cached = await this.mediaVerdictCache.lookup(
        message.accountId,
        contentHash,
        PROMPT_VERSIONS.vision,
      );

      let analysis;
      if (cached) {
        this.logger.log(
          `Verdict cache HIT for ${mediaTypeLabel} ${messageId} (${cached.category ?? 'SAFE'}) — skipped vision call`,
        );
        analysis = cached;
      } else {
        analysis = await this.visionService.analyzeImage(
          tempFilePath,
          contextMessages,
          message.accountId,
          false,
          data.language,
        );
        await this.mediaVerdictCache.store(
          message.accountId,
          contentHash,
          analysis,
          PROMPT_VERSIONS.vision,
          this.configService.get<string>('OPENROUTER_VISION_MODEL') ?? 'magenli-vision',
        );
      }

      // Process analysis and create detection if filters pass
      const { detectionCreated: created } = await this.detectionFilterService.processAnalysis(
        analysis,
        { id: message.id, userId: message.userId, accountId: message.accountId },
        contextMessages,
        'image',
      );
      detectionCreated = created;

      // Mark as analyzed
      await this.messageService.markAsAnalyzed(messageId);

      // Delete if non-harmful and privacy mode is enabled
      await this.messageDeletionService.deleteIfNonHarmful(messageId, detectionCreated);

      this.logger.log(`✅ Completed ${mediaTypeLabel} message analysis: ${messageId}`);
    } catch (error) {
      if (isBudgetExceededError(error)) {
        this.logger.warn(`Image message ${messageId} failed: budget_exceeded`);
        await this.messageService.markAsFailed(messageId, 'budget_exceeded');
        return;
      }

      this.logger.error(
        `Failed to process image message ${messageId}: ${error.message}`,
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
