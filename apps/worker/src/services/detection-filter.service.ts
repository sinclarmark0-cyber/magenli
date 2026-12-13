import { Injectable, Logger } from '@nestjs/common';
import { ConfigService as AppConfigService } from './config.service';
import { DetectionService } from './detection.service';
import { HarmCategory } from '../shared/prisma-types';
import { PROMPT_VERSIONS } from './prompt-generator.service';

/**
 * Analysis result from AI services (text/vision/audio)
 */
export interface AnalysisResult {
  category: HarmCategory | null;
  confidence: number;
  reasoning: string;
}

/**
 * Message metadata needed for filtering decisions
 */
export interface MessageInfo {
  id: string;
  userId: string;
  accountId: string;
}

/**
 * Result of the detection filtering process
 */
export interface FilterResult {
  /** Whether a detection was created */
  detectionCreated: boolean;
  /** Reason for skipping (if not created) */
  skipReason?: 'no_category' | 'category_disabled' | 'below_threshold';
}

/**
 * DetectionFilterService consolidates the detection filtering logic that was
 * previously duplicated across all three processor services.
 *
 * Responsibilities:
 * 1. Fetch account config (category filters, confidence threshold)
 * 2. Apply filtering rules (enabled categories, confidence threshold)
 * 3. Create detection record if filters pass
 *
 * This eliminates ~25 lines of duplicated code from each processor.
 */
@Injectable()
export class DetectionFilterService {
  private readonly logger = new Logger(DetectionFilterService.name);

  constructor(
    private appConfigService: AppConfigService,
    private detectionService: DetectionService,
  ) {}

  /**
   * Process an analysis result and create a detection if it passes all filters.
   *
   * @param analysis - The AI analysis result
   * @param message - Message metadata (id, userId, accountId)
   * @param contextMessages - Context messages for the detection record
   * @param messageType - Type for logging (text, audio, image)
   * @returns FilterResult indicating if detection was created
   */
  async processAnalysis(
    analysis: AnalysisResult,
    message: MessageInfo,
    contextMessages: any[],
    messageType: 'text' | 'audio' | 'image' | 'video' = 'text',
  ): Promise<FilterResult> {
    // No harmful content detected
    if (!analysis.category) {
      this.logger.debug(`No harmful content detected in ${messageType} message ${message.id}`);
      return { detectionCreated: false, skipReason: 'no_category' };
    }

    // Fetch account config for filtering
    const config = await this.appConfigService.getConfig(message.accountId);

    // Check if category is enabled
    if (!config.enabledCategories.includes(analysis.category)) {
      this.logger.debug(
        `Category ${analysis.category} is disabled for user ${message.userId}, ` +
          `skipping detection for ${messageType} ${message.id}`,
      );
      return { detectionCreated: false, skipReason: 'category_disabled' };
    }

    // Check confidence threshold
    if (analysis.confidence < config.confidenceThreshold) {
      this.logger.debug(
        `Confidence ${analysis.confidence}% below threshold ${config.confidenceThreshold}% ` +
          `for user ${message.userId}, skipping detection for ${messageType} ${message.id}`,
      );
      return { detectionCreated: false, skipReason: 'below_threshold' };
    }

    // text + audio (transcribed text) use the text-harm prompt; image + video use the vision prompt.
    const promptVersion =
      messageType === 'image' || messageType === 'video'
        ? PROMPT_VERSIONS.vision
        : PROMPT_VERSIONS.textHarm;

    // All filters passed - create detection
    try {
      const detection = await this.detectionService.createDetection({
        userId: message.userId,
        accountId: message.accountId,
        messageId: message.id,
        category: analysis.category,
        confidence: analysis.confidence,
        reasoning: analysis.reasoning,
        contextMessages,
        promptVersion,
      });

      this.logger.log(
        `Detected harmful content in ${messageType} ${message.id} (account ${message.accountId}): ` +
          `${analysis.category} (confidence: ${analysis.confidence}%)`,
      );
      this.logger.debug(
        `Detection created with ID: ${detection.id}, messageId: ${detection.messageId}`,
      );

      return { detectionCreated: true };
    } catch (error) {
      this.logger.error(
        `Failed to create detection for ${messageType} ${message.id}: ${error.message}`,
        error.stack,
      );
      // Return false but don't throw - continue processing
      return { detectionCreated: false };
    }
  }
}
