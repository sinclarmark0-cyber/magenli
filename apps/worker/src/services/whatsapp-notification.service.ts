import { Injectable, Logger } from '@nestjs/common';
import { AppConfig, Detection, Message } from '@prisma/client';
import { AlertService, AlertContext } from './alert.service';
import axios from 'axios';

export interface SendNotificationResult {
  success: boolean;
  error?: string;
  messageId?: string;
  timestamp?: number;
}

// Partial WhatsAppAccount type returned by prisma include
interface PartialAccount {
  id: string;
  name: string;
  phoneNumber: string;
}

interface DetectionWithMessage extends Detection {
  Message: Message;
  Account: PartialAccount;
}

interface PendingNotification {
  accountId: string;
  chatId: string;
  messageId: string;
  timestamp: number;
  createdAt: Date;
}

/**
 * Service for sending WhatsApp notifications and auto-deleting them after a delay.
 * When harmful content is detected, sends a notification to the configured recipient,
 * then deletes the notification message after 2.5 seconds to keep the chat clean.
 */
@Injectable()
export class WhatsAppNotificationService {
  private readonly logger = new Logger(WhatsAppNotificationService.name);
  private readonly backendUrl: string;
  private readonly pendingNotifications = new Map<string, PendingNotification>();
  private readonly cleanupInterval: NodeJS.Timeout;

  constructor(
    private alertService: AlertService,
  ) {
    this.backendUrl = process.env.BACKEND_URL || 'http://localhost:3000';

    // Set up periodic cleanup of stale pending notifications (every 5 minutes)
    this.cleanupInterval = setInterval(() => this.cleanupStaleNotifications(), 5 * 60 * 1000);

    this.logger.log('WhatsAppNotificationService initialized with immediate deletion');
  }

  /**
   * Send a WhatsApp notification for a detected harmful message.
   * After sending, schedules deletion of the notification message.
   *
   * @param detection - The detection with message and account details
   * @param config - The account configuration containing alertRecipient
   * @returns Result indicating success/failure and notification details
   */
  async sendNotification(
    detection: DetectionWithMessage,
    config: AppConfig,
  ): Promise<SendNotificationResult> {
    const { alertRecipient } = config;

    // Validate alertRecipient is configured
    if (!alertRecipient || alertRecipient.trim() === '') {
      return {
        success: false,
        error: 'No alertRecipient configured',
      };
    }

    const normalizedRecipient = this.normalizeWhatsAppId(alertRecipient);

    // Validate WhatsApp ID format
    if (!this.isValidWhatsAppId(normalizedRecipient)) {
      this.logger.warn(
        `Invalid alertRecipient format for account ${detection.accountId}: ${alertRecipient} (normalized: ${normalizedRecipient})`,
      );
      return {
        success: false,
        error: `Invalid alertRecipient format: ${alertRecipient}. Expected format: 1234567890@s.whatsapp.net or 1234567890@g.us`,
      };
    }

    try {
      // Format the alert message
      const alertContext: AlertContext = {
        detectionId: detection.id,
        messageId: detection.messageId,
        category: detection.category as any,
        confidence: detection.confidence,
        reasoning: detection.reasoning,
        senderName: detection.Message.senderName,
        chatName: detection.Message.chatName || 'Unknown',
        timestamp: detection.Message.timestamp,
        contentPreview: this.alertService.truncateContent(detection.Message.content || ''),
        messageType: detection.Message.type,
        language: (config.language as 'en' | 'he' | 'ru') || 'en',
      };

      const message = this.formatWhatsAppNotification(alertContext);

      // Send via backend internal endpoint
      const sendResult = await this.sendViaBackend(detection.accountId, normalizedRecipient, message);

      if (!sendResult.success) {
        return sendResult;
      }

      // Schedule deletion of the notification message
      if (sendResult.messageId && sendResult.timestamp) {
        this.scheduleNotificationDeletion({
          accountId: detection.accountId,
          chatId: normalizedRecipient,
          messageId: sendResult.messageId,
          timestamp: sendResult.timestamp,
          createdAt: new Date(),
        });
      }

      return {
        success: true,
        messageId: sendResult.messageId,
        timestamp: sendResult.timestamp,
      };
    } catch (error: any) {
      this.logger.error(`Failed to send WhatsApp notification: ${error.message}`, error.stack);
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * Format alert message for WhatsApp.
   * Uses the existing AlertService.formatAlertMessage() but adapts for WhatsApp.
   */
  private formatWhatsAppNotification(context: AlertContext): string {
    // Reuse the existing alert message format
    return this.alertService.formatAlertMessage(context);
  }

  /**
   * Send notification via backend internal endpoint.
   * Returns message metadata (messageId, timestamp) for deletion.
   */
  private async sendViaBackend(
    accountId: string,
    chatId: string,
    content: string,
  ): Promise<SendNotificationResult> {
    const internalApiKey = process.env.INTERNAL_API_KEY;
    if (!internalApiKey) {
      throw new Error('INTERNAL_API_KEY not configured in worker environment');
    }

    try {
      const response = await axios.post(
        `${this.backendUrl}/api/whatsapp/internal/send-alert`,
        {
          accountId,
          chatId,
          content,
        },
        {
          headers: {
            'X-Internal-API-Key': internalApiKey,
          },
          timeout: 30000, // 30 second timeout
        },
      );

      if (response.status !== 200 && response.status !== 201) {
        throw new Error(`Backend returned status ${response.status}`);
      }

      const data = response.data;
      this.logger.log(`WhatsApp notification sent successfully to ${chatId}`);

      return {
        success: true,
        messageId: data.messageId,
        timestamp: data.messageTimestamp,
      };
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        if (error.response) {
          const errorMessage = error.response.data?.message || error.response.data?.error || 'Unknown error';
          throw new Error(`Backend error: ${error.response.status} - ${errorMessage}`);
        } else if (error.request) {
          throw new Error('No response from backend WhatsApp service');
        }
      }
      throw error;
    }
  }

  /**
   * Schedule deletion of a notification message after a short delay.
   * Deletion happens asynchronously and doesn't block the alert flow.
   */
  private scheduleNotificationDeletion(notification: PendingNotification): void {
    const deleteDelayMs = 2500;
    const key = `${notification.accountId}:${notification.messageId}`;
    this.pendingNotifications.set(key, notification);

    // Delete after a short delay to allow delivery/encryption to settle
    setTimeout(() => {
      this.deleteNotificationMessage(notification)
        .then(() => this.pendingNotifications.delete(key))
        .catch((error) => {
          this.logger.warn(`Failed to delete notification ${notification.messageId}: ${error.message}`);
          this.pendingNotifications.delete(key);
        });
    }, deleteDelayMs);

    this.logger.debug(`Scheduled deletion of notification ${notification.messageId} in ${deleteDelayMs}ms`);
  }

  /**
   * Delete a notification message via backend internal endpoint for sent messages.
   */
  private async deleteNotificationMessage(notification: PendingNotification): Promise<void> {
    const internalApiKey = process.env.INTERNAL_API_KEY;
    if (!internalApiKey) {
      this.logger.warn('INTERNAL_API_KEY not configured, cannot delete notification message');
      return;
    }

    try {
      await axios.post(
        `${this.backendUrl}/api/whatsapp/internal/delete-sent-message`,
        {
          accountId: notification.accountId,
          chatId: notification.chatId,
          messageId: notification.messageId,
          messageTimestamp: notification.timestamp,
        },
        {
          headers: {
            'X-Internal-API-Key': internalApiKey,
          },
          timeout: 15000, // 15 second timeout for deletion
        },
      );

      this.logger.debug(`Notification message deleted: ${notification.messageId}`);
    } catch (error: any) {
      // Don't throw - deletion failures should not be critical
      if (axios.isAxiosError(error)) {
        const errorMsg = error.response?.data?.message || error.message;
        this.logger.warn(`Failed to delete notification message ${notification.messageId}: ${errorMsg}`);
      } else {
        this.logger.warn(`Failed to delete notification message ${notification.messageId}: ${error.message}`);
      }
    }
  }

  /**
   * Validate WhatsApp ID format.
   * Accepts both individual contacts and groups.
   *
   * Valid formats:
   * - Individual: 1234567890@s.whatsapp.net (canonical)
   * - Individual: 1234567890@c.us (legacy/internal, also valid)
   * - Group: 1234567890@g.us
   */
  private isValidWhatsAppId(id: string): boolean {
    const individualPattern = /^\d+@s\.whatsapp\.net$/;
    const groupPattern = /^\d+@g\.us$/;
    return individualPattern.test(id) || groupPattern.test(id);
  }

  /**
   * Normalize WhatsApp IDs to canonical formats for more reliable encryption/session handling.
   * - `123@c.us` -> `123@s.whatsapp.net`
   */
  private normalizeWhatsAppId(id: string): string {
    const trimmed = id?.trim?.() ?? id;
    if (typeof trimmed === 'string' && trimmed.endsWith('@c.us')) {
      return trimmed.replace('@c.us', '@s.whatsapp.net');
    }
    return trimmed;
  }

  /**
   * Clean up stale pending notifications older than 5 minutes.
   * Prevents memory leaks from failed deletions.
   */
  private cleanupStaleNotifications(): void {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    let cleaned = 0;

    for (const [key, notification] of this.pendingNotifications.entries()) {
      if (notification.createdAt < fiveMinutesAgo) {
        this.pendingNotifications.delete(key);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      this.logger.debug(`Cleaned up ${cleaned} stale pending notifications`);
    }
  }

  /**
   * Cleanup method to be called on service destruction.
   */
  onModuleDestroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
  }
}
