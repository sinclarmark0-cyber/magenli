import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { AlertService, AlertContext } from './alert.service';
import { RateLimitService } from './rate-limit.service';
import { ConfigService } from './config.service';
import { EmailService, EmailAlertContext } from './email.service';
import { WhatsAppNotificationService } from './whatsapp-notification.service';
import { PushNotificationService } from './push-notification.service';
import { formatDisplayName } from '../utils/phone-formatter';
import axios from 'axios';

export interface ForwardResult {
  success: boolean;
  error?: string;
  rateLimited?: boolean;
  nonRetryable?: boolean; // Indicates error is non-retryable (auth, client not ready, etc.)
}

// Hard-coded rate limit - not exposed to users
const MAX_NOTIFICATIONS_PER_HOUR = 15;

@Injectable()
export class ForwardingService {
  private readonly logger = new Logger(ForwardingService.name);
  private readonly backendUrl: string;

  constructor(
    private prisma: PrismaService,
    private alertService: AlertService,
    private rateLimitService: RateLimitService,
    private configService: ConfigService,
    private emailService: EmailService,
    private whatsappNotificationService: WhatsAppNotificationService,
    private pushNotificationService: PushNotificationService,
  ) {
    this.backendUrl = process.env.BACKEND_URL || 'http://localhost:3000';
  }

  /**
   * Forward a detection alert to the configured recipient
   * Uses atomic "claim" pattern to prevent duplicate processing
   */
  async forwardDetection(detectionId: string): Promise<ForwardResult> {
    try {
      // ATOMIC CLAIM: Try to mark the detection as forwarded before processing
      // This prevents race conditions where multiple cycles process the same detection
      const claimResult = await this.prisma.detection.updateMany({
        where: {
          id: detectionId,
          isForwarded: false, // Only claim if not already forwarded
        },
        data: {
          isForwarded: true,
          forwardedAt: new Date(),
        },
      });

      // If no rows were affected, the detection was already claimed by another cycle
      if (claimResult.count === 0) {
        this.logger.debug(`Detection ${detectionId} already claimed by another process`);
        return { success: true };
      }

      // Successfully claimed the detection - now fetch it for processing
      const detection = await this.prisma.detection.findUnique({
        where: { id: detectionId },
        include: {
          Message: true,
          Account: {
            select: {
              id: true,
              name: true,
              phoneNumber: true,
            },
          },
        },
      });

      if (!detection) {
        throw new Error(`Detection ${detectionId} not found after claiming`);
      }

      // Get config for the account
      const config = await this.configService.getConfig(detection.accountId);

      // Special handling for poll detections - always process regardless of settings
      const isPollDetection = detection.Message.type === 'POLL';

      // Check if category is enabled (skip for polls)
      if (!isPollDetection) {
        const categoryEnabled = await this.configService.isCategoryEnabled(detection.accountId, detection.category as any);
        if (!categoryEnabled) {
        this.logger.log(`Category ${detection.category} is disabled for user ${detection.userId}, skipping alert`);
          return { success: true }; // Not an error, just filtered out
        }
      }

      // Check confidence threshold (skip for polls)
      if (!isPollDetection) {
        const meetsThreshold = await this.configService.meetsConfidenceThreshold(detection.accountId, detection.confidence);
        if (!meetsThreshold) {
          this.logger.log(
            `Detection confidence ${detection.confidence}% below threshold for user ${detection.userId}, skipping alert`
          );
          return { success: true }; // Not an error, just filtered out
        }
      }

      // Check rate limit (hard-coded, not user-configurable)
      const canForward = await this.rateLimitService.canForward(detection.userId, MAX_NOTIFICATIONS_PER_HOUR);
      if (!canForward) {
        this.logger.warn(`Rate limit (${MAX_NOTIFICATIONS_PER_HOUR}/hour) exceeded for detection ${detectionId} (user ${detection.userId})`);
        return { success: false, rateLimited: true, error: 'Rate limit exceeded' };
      }

      // Prepare alert context with account information
      const accountName = detection.Account?.name || detection.Account?.phoneNumber || 'Unknown Account';

      // Format sender and chat names for display (handles raw phone numbers and group JIDs)
      const formattedSenderName = formatDisplayName(
        detection.Message.senderName,
        detection.Message.senderId,
        'Unknown Sender'
      );
      const formattedChatName = formatDisplayName(
        detection.Message.chatName,
        detection.Message.chatId,
        'Unknown Chat'
      );

      const emailContext: EmailAlertContext = {
        detectionId: detection.id,
        messageId: detection.messageId,
        accountId: detection.accountId,
        accountName: accountName,
        category: detection.category as any,
        confidence: detection.confidence,
        reasoning: detection.reasoning,
        senderName: formattedSenderName,
        chatName: formattedChatName,
        chatId: detection.Message.chatId,
        timestamp: detection.Message.timestamp,
        contentPreview: this.alertService.truncateContent(detection.Message.content || ''),
        messageType: detection.Message.type,
        language: (config.language as 'en' | 'he' | 'ru') || 'en',
      };

      // Send WhatsApp notification if alertRecipient is configured
      // Commented out - WhatsApp notifications disabled
      /*
      if (config.alertRecipient && config.alertRecipient.trim() !== '') {
        try {
          this.logger.log(`Sending WhatsApp notification to ${config.alertRecipient} for detection ${detectionId}`);
          const whatsappResult = await this.whatsappNotificationService.sendNotification(detection, config);

          if (whatsappResult.success) {
            this.logger.log(`WhatsApp notification sent successfully to ${config.alertRecipient}`);
          } else {
            this.logger.warn(`WhatsApp notification failed: ${whatsappResult.error}`);
            // Don't fail entire forward - continue with email
          }
        } catch (error) {
          this.logger.error(`WhatsApp notification error: ${error.message}`);
          // Continue with email forwarding
        }
      } else {
        this.logger.debug(`No alertRecipient configured for account ${detection.accountId}, skipping WhatsApp notification`);
      }
      */

      // Send email if alertEmail is configured AND email alerts are enabled
      if (config.enableEmailAlerts && config.alertEmail && config.alertEmail.trim() !== '') {
        this.logger.log(`Sending email alert to ${config.alertEmail} for detection ${detectionId}`);
        await this.emailService.sendAlert(config.alertEmail, emailContext);
      } else if (!config.enableEmailAlerts) {
        this.logger.debug(`Email alerts disabled for account ${detection.accountId}, skipping email notification`);
      } else {
        this.logger.debug(`No alertEmail configured for account ${detection.accountId}, skipping email notification`);
      }

      // Send push notification if enabled
      if (!config.enablePushAlerts) {
        this.logger.debug(`Push alerts disabled for account ${detection.accountId}, skipping push notification`);
      } else {
      try {
        this.logger.log(`Sending push notification for detection ${detectionId}`);
        const pushResult = await this.pushNotificationService.sendDetectionAlert({
          id: detection.id,
          userId: detection.userId,
          category: detection.category,
          confidence: detection.confidence,
          senderName: formattedSenderName,
          chatName: formattedChatName,
          accountName: accountName,
          contentPreview: emailContext.contentPreview,
          messageType: detection.Message.type,
        });

        if (pushResult.success) {
          this.logger.log(
            `Push notification sent: ${pushResult.push.sent} devices, ` +
              `websocket: ${pushResult.websocketOnline ? 'online' : 'offline'}`,
          );
        } else if (pushResult.error) {
          this.logger.debug(`Push notification skipped: ${pushResult.error}`);
        }
      } catch (error) {
        // Don't fail the forward if push fails
        this.logger.warn(`Push notification failed: ${error.message}`);
      }
      }

      // Check if at least one notification method was configured and enabled
      const emailConfigured = config.enableEmailAlerts && !!config.gmailSenderEmail && !!config.gmailAppPasswordEnc && !!config.alertEmail && config.alertEmail.trim() !== '';
      const pushEnabled = config.enablePushAlerts;
      if (!emailConfigured && !pushEnabled) {
        this.logger.log(`Alert not sent for detection ${detectionId}: No notification methods enabled/configured for user ${detection.userId}. Configure alert settings to receive alerts.`);
        return { success: true }; // Not an error, just skipped due to missing config
      }

      // Log forward for rate limiting
      await this.rateLimitService.logForward(detection.userId, detection.accountId, detection.Message.chatId);

      this.logger.log(`Successfully forwarded detection ${detectionId}`);
      return { success: true };
    } catch (error) {
      this.logger.error(`Failed to forward detection ${detectionId}: ${error.message}`, error.stack);

      // Check if this is a non-retryable error (auth errors, client not ready, etc.)
      const isNonRetryable = this.isNonRetryableError(error.message);

      if (isNonRetryable) {
        this.logger.warn(
          `Non-retryable error for detection ${detectionId}. Already marked as processed to prevent retry. ` +
          `User should check WhatsApp client status. Error: ${error.message}`
        );

        // Detection is already marked as forwarded (claimed at start), so it won't be retried
        return { success: false, error: error.message, nonRetryable: true };
      }

      // For retryable errors, we keep the detection marked as forwarded
      // The alert processor's retry logic will handle re-queuing if needed
      return { success: false, error: error.message };
    }
  }

  /**
   * Check if an error is non-retryable (authentication, client not ready, etc.)
   */
  private isNonRetryableError(errorMessage: string): boolean {
    const nonRetryablePatterns = [
      'No token provided',
      'Unauthorized',
      'Invalid token',
      'Invalid internal API key',
      'WhatsApp client is not ready',
      'Please authenticate first',
      'SERVICE_UNAVAILABLE',
      '401',
      '403',
      '503',
    ];
    
    return nonRetryablePatterns.some(pattern => 
      errorMessage.toLowerCase().includes(pattern.toLowerCase())
    );
  }

  /**
   * Send alert message via backend WhatsApp service using internal endpoint with API key
   */
  private async sendAlert(recipient: string, message: string, userId: string): Promise<void> {
    try {
      const internalApiKey = process.env.INTERNAL_API_KEY;
      if (!internalApiKey) {
        throw new Error('INTERNAL_API_KEY not configured in worker environment');
      }

      const response = await axios.post(
        `${this.backendUrl}/api/whatsapp/internal/send-alert`,
        {
          chatId: recipient,
          content: message,
          userId: userId, // Required: tells backend which user's WhatsApp client to use
        },
        {
          headers: {
            'X-Internal-API-Key': internalApiKey,
          },
          timeout: 30000, // 30 second timeout
        }
      );

      if (response.status !== 200 && response.status !== 201) {
        throw new Error(`Backend returned status ${response.status}`);
      }

      this.logger.log(`Alert sent successfully to ${recipient} using user ${userId}'s WhatsApp client`);
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if (error.response) {
          throw new Error(
            `Backend error: ${error.response.status} - ${JSON.stringify(error.response.data)}`
          );
        } else if (error.request) {
          throw new Error('No response from backend WhatsApp service');
        }
      }
      throw error;
    }
  }

  /**
   * Retry forwarding for failed detections
   */
  async retryFailedForwards(maxRetries: number = 3): Promise<void> {
    try {
      // Get unforwarded detections older than 5 minutes
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
      
      const unforwarded = await this.prisma.detection.findMany({
        where: {
          isForwarded: false,
          createdAt: {
            lt: fiveMinutesAgo,
          },
        },
        take: maxRetries,
        orderBy: {
          createdAt: 'asc',
        },
      });

      if (unforwarded.length === 0) {
        return;
      }

      this.logger.log(`Retrying ${unforwarded.length} failed forwards`);

      for (const detection of unforwarded) {
        const result = await this.forwardDetection(detection.id);
        if (!result.success) {
          this.logger.warn(`Retry failed for detection ${detection.id}: ${result.error}`);
        }
      }
    } catch (error) {
      this.logger.error(`Error in retry process: ${error.message}`, error.stack);
    }
  }
}

