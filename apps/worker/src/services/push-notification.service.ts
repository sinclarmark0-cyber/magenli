import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';

export interface PushNotificationPayload {
  userId: string;
  title: string;
  body: string;
  detectionId?: string;
  accountName?: string;
  senderName?: string;
  chatName?: string;
  category?: string;
  confidence?: number;
}

export interface PushNotificationResult {
  success: boolean;
  push: {
    sent: number;
    failed: number;
  };
  websocketOnline: boolean;
  error?: string;
}

@Injectable()
export class PushNotificationService {
  private readonly logger = new Logger(PushNotificationService.name);
  private readonly backendUrl: string;
  private readonly internalApiKey: string;

  constructor() {
    this.backendUrl = process.env.BACKEND_URL || 'http://localhost:3000';
    this.internalApiKey = process.env.INTERNAL_API_KEY || '';

    if (!this.internalApiKey) {
      this.logger.warn(
        'INTERNAL_API_KEY not configured. Push notifications will fail.',
      );
    }
  }

  /**
   * Send push notification via backend internal endpoint
   */
  async sendNotification(
    payload: PushNotificationPayload,
  ): Promise<PushNotificationResult> {
    if (!this.internalApiKey) {
      this.logger.warn('Cannot send push notification: INTERNAL_API_KEY not configured');
      return {
        success: false,
        push: { sent: 0, failed: 0 },
        websocketOnline: false,
        error: 'INTERNAL_API_KEY not configured',
      };
    }

    try {
      const response = await axios.post<PushNotificationResult>(
        `${this.backendUrl}/api/notifications/internal/send-push`,
        payload,
        {
          headers: {
            'X-Internal-API-Key': this.internalApiKey,
            'Content-Type': 'application/json',
          },
          timeout: 10000, // 10 second timeout
        },
      );

      this.logger.log(
        `Push notification sent for user ${payload.userId}: ` +
          `${response.data.push.sent} sent, ${response.data.push.failed} failed, ` +
          `websocket: ${response.data.websocketOnline ? 'online' : 'offline'}`,
      );

      return response.data;
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || error.message
        : error instanceof Error
          ? error.message
          : 'Unknown error';

      this.logger.error(`Failed to send push notification: ${message}`);

      return {
        success: false,
        push: { sent: 0, failed: 0 },
        websocketOnline: false,
        error: message,
      };
    }
  }

  /**
   * Line shown under the metadata row: text preview or a short label for non-text / empty body.
   */
  private buildPushMessageSnippet(contentPreview: string, messageType: string): string {
    const preview = contentPreview?.trim();
    if (preview && preview !== '[No content]') {
      return preview;
    }
    const typeLabel = messageType.replace(/_/g, ' ').toLowerCase();
    if (typeLabel) {
      return `${typeLabel.charAt(0).toUpperCase()}${typeLabel.slice(1)} message`;
    }
    return '';
  }

  /**
   * Send detection alert notification
   */
  async sendDetectionAlert(detection: {
    id: string;
    userId: string;
    category: string;
    confidence: number;
    senderName: string;
    chatName: string;
    accountName: string;
    contentPreview: string;
    messageType: string;
  }): Promise<PushNotificationResult> {
    const baseLine = `From ${detection.senderName} in ${detection.chatName} (${detection.accountName}) - ${detection.confidence}% confidence`;
    const snippet = this.buildPushMessageSnippet(
      detection.contentPreview,
      detection.messageType,
    );
    const body = snippet ? `${baseLine}\n\n${snippet}` : baseLine;

    const payload: PushNotificationPayload = {
      userId: detection.userId,
      title: `Alert: ${detection.category.replace(/_/g, ' ')}`,
      body,
      detectionId: detection.id,
      accountName: detection.accountName,
      senderName: detection.senderName,
      chatName: detection.chatName,
      category: detection.category,
      confidence: detection.confidence,
    };

    return this.sendNotification(payload);
  }
}
