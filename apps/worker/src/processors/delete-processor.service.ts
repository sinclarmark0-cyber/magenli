import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ConfigService as AppConfigService } from '../services/config.service';
import { RateLimitService } from '../services/rate-limit.service';
import axios from 'axios';

// Hard-coded rate limit - not exposed to users
const MAX_DELETIONS_PER_HOUR = 15;

@Injectable()
export class DeleteProcessorService implements OnModuleInit {
  private readonly logger = new Logger(DeleteProcessorService.name);
  private isProcessing = false;
  private processingInterval: NodeJS.Timeout | null = null;
  private readonly backendUrl: string;
  private readonly internalApiKey: string;

  constructor(
    private prisma: PrismaService,
    private appConfigService: AppConfigService,
    private rateLimitService: RateLimitService,
  ) {
    // Prefer internal URL if provided (e.g. docker/network routing); fall back to public backend URL.
    this.backendUrl = process.env.BACKEND_INTERNAL_URL || process.env.BACKEND_URL || 'http://localhost:3000';
    this.internalApiKey = process.env.INTERNAL_API_KEY || '';
    
    if (!this.internalApiKey) {
      this.logger.warn('INTERNAL_API_KEY not configured. Message deletion will fail.');
    }
  }

  onModuleInit() {
    // Start processing deletions
    this.startProcessing();
  }

  /**
   * Start the deletion processing loop
   */
  startProcessing() {
    this.logger.log('Starting delete processor...');

    // Process immediately on start
    this.processDeleteRequests();

    // Then check every 30 seconds
    this.processingInterval = setInterval(() => {
      this.processDeleteRequests();
    }, 30000); // 30 seconds
  }

  /**
   * Stop the deletion processing loop
   */
  stopProcessing() {
    if (this.processingInterval) {
      clearInterval(this.processingInterval);
      this.processingInterval = null;
      this.logger.log('Delete processor stopped');
    }
  }

  /**
   * Process pending deletion requests
   */
  async processDeleteRequests() {
    if (this.isProcessing) {
      this.logger.debug('Delete processing already in progress, skipping...');
      return;
    }

    this.isProcessing = true;

    try {
      // Get undeleted detections with high confidence
      const undeleted = await this.prisma.detection.findMany({
        where: {
          isDeleted: false,
        },
        include: {
          Message: true,
        },
        orderBy: {
          createdAt: 'asc',
        },
        take: 10, // Process up to 10 at a time
      });

      if (undeleted.length === 0) {
        this.logger.debug('No pending deletion requests to process');
        return;
      }

      this.logger.log(`Processing ${undeleted.length} pending deletion request(s)`);

      let successCount = 0;
      let skippedCount = 0;
      let rateLimitedCount = 0;
      let errorCount = 0;

      for (const detection of undeleted) {
        try {
          const result = await this.deleteDetectedMessage(detection.id);

          if (result.success) {
            successCount++;
          } else if (result.skipped) {
            skippedCount++;
          } else if (result.rateLimited) {
            rateLimitedCount++;
            // If rate limited, stop processing more deletions
            this.logger.warn(`Rate limit (${MAX_DELETIONS_PER_HOUR}/hour) reached, stopping deletion processing for this cycle`);
            break;
          } else {
            errorCount++;
          }

          // Small delay between deletions to avoid overwhelming the system
          await this.sleep(1000);
        } catch (error) {
          this.logger.error(
            `Error processing deletion for detection ${detection.id}: ${error.message}`,
            error.stack
          );
          errorCount++;
        }
      }

      this.logger.log(
        `Deletion processing complete: ${successCount} deleted, ${skippedCount} skipped, ${rateLimitedCount} rate-limited, ${errorCount} errors`
      );
    } catch (error) {
      this.logger.error(`Error in deletion processing loop: ${error.message}`, error.stack);
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Delete a detected message
   */
  private async deleteDetectedMessage(detectionId: string): Promise<{
    success: boolean;
    skipped?: boolean;
    rateLimited?: boolean;
    error?: string;
  }> {
    try {
      // Get detection with related message
      const detection = await this.prisma.detection.findUnique({
        where: { id: detectionId },
        include: {
          Message: true,
        },
      });

      if (!detection) {
        this.logger.warn(`Detection ${detectionId} not found`);
        return { success: false, error: 'Detection not found' };
      }

      // Get account config
      const config = await this.appConfigService.getConfig(detection.accountId);

      // Check if auto-delete is enabled
      if (!config.autoDeleteHarmful) {
        this.logger.debug(`Auto-delete disabled for user ${detection.userId}, skipping detection ${detectionId}`);
        // Mark as processed to prevent retrying
        await this.prisma.detection.update({
          where: { id: detectionId },
          data: { 
            isDeleted: true,
            deletedAt: new Date(),
          },
        });
        return { success: true, skipped: true };
      }

      // Check if detection meets auto-delete confidence threshold
      if (detection.confidence < config.autoDeleteThreshold) {
        this.logger.debug(
          `Detection ${detectionId} confidence (${detection.confidence}%) below auto-delete threshold (${config.autoDeleteThreshold}%), skipping`
        );
        // Mark as processed to prevent retrying
        await this.prisma.detection.update({
          where: { id: detectionId },
          data: { 
            isDeleted: true,
            deletedAt: new Date(),
          },
        });
        return { success: true, skipped: true };
      }

      // Check if category is enabled
      const categoryEnabled = config.enabledCategories.includes(detection.category);
      if (!categoryEnabled) {
        this.logger.debug(
          `Detection ${detectionId} category ${detection.category} not enabled for user ${detection.userId}, skipping`
        );
        // Mark as processed to prevent retrying
        await this.prisma.detection.update({
          where: { id: detectionId },
          data: { 
            isDeleted: true,
            deletedAt: new Date(),
          },
        });
        return { success: true, skipped: true };
      }

      // Check rate limit (hard-coded, not user-configurable)
      const canDelete = await this.rateLimitService.canForward(
        detection.userId,
        MAX_DELETIONS_PER_HOUR
      );

      if (!canDelete) {
        this.logger.warn(
          `Rate limit (${MAX_DELETIONS_PER_HOUR}/hour) reached for user ${detection.userId}, cannot delete detection ${detectionId}`
        );
        return { success: false, rateLimited: true };
      }

      // Skip actual WhatsApp deletion for POLL category detections
      // Polls are only deleted if their content triggers a separate harmful detection
      // (e.g., BULLYING, VIOLENCE). The POLL detection itself just serves as notification.
      if (detection.category === 'POLL') {
        this.logger.debug(
          `Skipping WhatsApp deletion for POLL-category detection ${detectionId} - polls only deleted for harmful content`
        );
        // Mark as processed to prevent retry loops
        await this.prisma.detection.update({
          where: { id: detectionId },
          data: {
            isDeleted: true,
            deletedAt: new Date(),
          },
        });
        return { success: true, skipped: true };
      }

      // Call backend to delete the WhatsApp message
      try {
        await axios.post(
          `${this.backendUrl}/api/whatsapp/internal/delete-message`,
          {
            accountId: detection.accountId,
            // Backend expects the stored Message.whatsappMessageId (it will look up the DB record and derive Baileys context).
            messageId: detection.Message.whatsappMessageId,
          },
          {
            headers: {
              'x-internal-api-key': this.internalApiKey,
              'Content-Type': 'application/json',
            },
          }
        );

        this.logger.log(`Successfully deleted WhatsApp message ${detection.Message.whatsappMessageId} for detection ${detectionId}`);
      } catch (error: any) {
        this.logger.error(
          `Failed to delete WhatsApp message for detection ${detectionId}: ${error.message}`,
          error.stack
        );
        // Don't throw - we'll mark as deleted anyway to prevent retry loops
        // The message might already be deleted or not exist
      }

      // Mark as deleted in database
      await this.prisma.detection.update({
        where: { id: detectionId },
        data: {
          isDeleted: true,
          deletedAt: new Date(),
        },
      });

      // Log for rate limiting
      await this.rateLimitService.logForward(
        detection.userId,
        detection.accountId,
        detection.Message.chatId
      );

      return { success: true };
    } catch (error: any) {
      this.logger.error(
        `Error deleting message for detection ${detectionId}: ${error.message}`,
        error.stack
      );
      return { success: false, error: error.message };
    }
  }

  /**
   * Get content preview from message
   */
  private getContentPreview(message: any): string {
    if (message.content) {
      return message.content.length > 200
        ? message.content.substring(0, 200) + '...'
        : message.content;
    }

    if (message.hasMedia) {
      return `[${message.type} - ${message.mediaUrl || 'Media file'}]`;
    }

    return '[No content preview available]';
  }

  /**
   * Manual trigger for deletion processing (useful for testing)
   */
  async triggerProcessing() {
    this.logger.log('Manual deletion processing triggered');
    await this.processDeleteRequests();
  }

  /**
   * Sleep helper
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
