import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ConfigService as AppConfigService } from './config.service';
import axios from 'axios';

@Injectable()
export class MessageDeletionService {
  private readonly logger = new Logger(MessageDeletionService.name);
  private readonly backendUrl: string;
  private readonly internalApiKey: string;

  constructor(
    private prisma: PrismaService,
    private appConfigService: AppConfigService,
  ) {
    this.backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://localhost:3000';
    this.internalApiKey = process.env.INTERNAL_API_KEY || '';

    if (!this.internalApiKey) {
      this.logger.warn('INTERNAL_API_KEY not set - media deletion will fail');
    }
  }

  /**
   * Deletes a message if privacy mode is enabled and the message is non-harmful
   * @param messageId The message ID to potentially delete
   * @param hasDetection Whether the message has a detection (harmful content)
   */
  async deleteIfNonHarmful(messageId: string, hasDetection: boolean): Promise<void> {
    try {
      // Fetch the message to get userId, accountId and media info
      const message = await this.prisma.message.findUnique({
        where: { id: messageId },
        select: {
          id: true,
          userId: true,
          accountId: true,
          mediaKey: true,
          hasMedia: true,
        },
      });

      if (!message) {
        this.logger.warn(`Message ${messageId} not found for deletion check`);
        return;
      }

      // Get account's privacy mode setting
      const config = await this.appConfigService.getConfig(message.accountId);

      // Skip if privacy mode is disabled
      if (!config.privacyMode) {
        return;
      }

      // Skip if message has detection (keep harmful messages)
      if (hasDetection) {
        this.logger.debug(`Keeping harmful message ${messageId} (privacy mode active)`);
        return;
      }

      // Delete media via backend internal API if exists
      if (message.hasMedia && message.mediaKey) {
        try {
          await this.deleteMedia(message.mediaKey);
          this.logger.debug(`Deleted media ${message.mediaKey} for message ${messageId}`);
        } catch (error) {
          this.logger.error(
            `Failed to delete media ${message.mediaKey} for message ${messageId}: ${error.message}`,
          );
          // Continue with message deletion even if media deletion fails
        }
      }

      // Delete message from database
      await this.prisma.message.delete({
        where: { id: messageId },
      });

      this.logger.log(
        `Deleted non-harmful message ${messageId} for user ${message.userId} (privacy mode)`,
      );
    } catch (error) {
      this.logger.error(
        `Error in deleteIfNonHarmful for message ${messageId}: ${error.message}`,
        error.stack,
      );
      // Don't throw - we don't want to fail the processor job if deletion fails
    }
  }

  /**
   * Calls the backend internal API to delete a media file
   * @param mediaKey The media key to delete
   */
  private async deleteMedia(mediaKey: string): Promise<void> {
    const url = `${this.backendUrl}/api/internal/media/${encodeURIComponent(mediaKey)}`;

    await axios.delete(url, {
      headers: {
        'x-internal-api-key': this.internalApiKey,
      },
      timeout: 5000, // 5 second timeout
    });
  }
}
