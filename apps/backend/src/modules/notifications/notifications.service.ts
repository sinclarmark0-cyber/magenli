import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';
import * as webpush from 'web-push';
import { CreatePushSubscriptionDto } from './dto/push-subscription.dto';
import { parsePushEndpoint, pushAgent } from './push-endpoint';

export interface PushPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: {
    detectionId?: string;
    url?: string;
  };
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly additionalPushHosts: string[];
  private vapidConfigured = false;

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
  ) {
    this.additionalPushHosts = (configService.get<string>('WEB_PUSH_ADDITIONAL_HOSTS') ?? '')
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);
  }

  onModuleInit() {
    this.initializeVapid();
  }

  private initializeVapid() {
    const publicKey = this.configService.get<string>('VAPID_PUBLIC_KEY');
    const privateKey = this.configService.get<string>('VAPID_PRIVATE_KEY');
    const subject = this.configService.get<string>('VAPID_SUBJECT');

    if (!publicKey || !privateKey) {
      this.logger.warn(
        'VAPID keys not configured. Push notifications will be disabled. ' +
          'Generate keys with: npx web-push generate-vapid-keys',
      );
      return;
    }

    try {
      webpush.setVapidDetails(
        subject || 'mailto:alerts@magenli.com',
        publicKey,
        privateKey,
      );
      this.vapidConfigured = true;
      this.logger.log('VAPID keys configured successfully');
    } catch (error: any) {
      this.logger.error(`Failed to configure VAPID: ${error.message}`);
    }
  }

  /**
   * Get the VAPID public key for frontend subscription
   */
  getVapidPublicKey(): string | null {
    return this.configService.get<string>('VAPID_PUBLIC_KEY') || null;
  }

  /**
   * Check if push notifications are available
   */
  isPushEnabled(): boolean {
    return this.vapidConfigured;
  }

  /**
   * Subscribe a user's device to push notifications
   */
  async subscribe(userId: string, dto: CreatePushSubscriptionDto) {
    if (!parsePushEndpoint(dto.endpoint, this.additionalPushHosts)) {
      throw new BadRequestException('Unsupported push subscription endpoint');
    }

    // Check if subscription already exists
    const existing = await this.prisma.pushSubscription.findUnique({
      where: { endpoint: dto.endpoint },
    });

    if (existing) {
      // Update the existing subscription (keys might have changed)
      if (existing.userId !== userId) {
        this.logger.warn(
          `Subscription endpoint ${dto.endpoint} already belongs to different user`,
        );
        throw new Error('Subscription endpoint already registered');
      }

      return this.prisma.pushSubscription.update({
        where: { id: existing.id },
        data: {
          p256dh: dto.keys.p256dh,
          auth: dto.keys.auth,
          updatedAt: new Date(),
        },
      });
    }

    return this.prisma.pushSubscription.create({
      data: {
        userId,
        endpoint: dto.endpoint,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
      },
    });
  }

  /**
   * Unsubscribe a device from push notifications
   */
  async unsubscribe(userId: string, endpoint: string) {
    const subscription = await this.prisma.pushSubscription.findUnique({
      where: { endpoint },
    });

    if (!subscription) {
      return { success: true, message: 'Subscription not found' };
    }

    if (subscription.userId !== userId) {
      throw new Error('Subscription does not belong to this user');
    }

    await this.prisma.pushSubscription.delete({
      where: { id: subscription.id },
    });

    return { success: true };
  }

  /**
   * Get all subscriptions for a user
   */
  async getUserSubscriptions(userId: string) {
    return this.prisma.pushSubscription.findMany({
      where: { userId },
      select: {
        id: true,
        endpoint: true,
        createdAt: true,
      },
    });
  }

  /**
   * Send push notification to all user's devices
   */
  async sendPushToUser(
    userId: string,
    payload: PushPayload,
  ): Promise<{ sent: number; failed: number }> {
    if (!this.vapidConfigured) {
      this.logger.warn('Push notifications not configured, skipping');
      return { sent: 0, failed: 0 };
    }

    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId },
    });

    if (subscriptions.length === 0) {
      this.logger.debug(`No push subscriptions found for user ${userId}`);
      return { sent: 0, failed: 0 };
    }

    let sent = 0;
    let failed = 0;

    for (const sub of subscriptions) {
      const endpoint = parsePushEndpoint(sub.endpoint, this.additionalPushHosts);
      if (!endpoint) {
        this.logger.warn(`Skipping subscription ${sub.id} with an unsupported push endpoint`);
        failed++;
        continue;
      }

      try {
        await webpush.sendNotification(
          {
            endpoint: endpoint.href,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          JSON.stringify(payload),
          {
            agent: pushAgent,
            timeout: 10_000,
            // Keep the message for up to 24h if the device is offline
            TTL: 60 * 60 * 24,
            // Time-sensitive alerts: deliver immediately instead of letting
            // the push service defer/drop them under battery management
            urgency: 'high',
          },
        );
        sent++;
        this.logger.debug(`Push sent to subscription ${sub.id}`);
      } catch (error: any) {
        // Handle expired/invalid subscriptions
        if (error.statusCode === 410 || error.statusCode === 404) {
          this.logger.log(
            `Removing expired subscription ${sub.id} (status: ${error.statusCode})`,
          );
          await this.prisma.pushSubscription.delete({
            where: { id: sub.id },
          });
        } else {
          this.logger.error(
            `Failed to send push to ${sub.id}: ${error.message}`,
          );
        }
        failed++;
      }
    }

    this.logger.log(
      `Push notifications for user ${userId}: ${sent} sent, ${failed} failed`,
    );
    return { sent, failed };
  }

  /**
   * Send detection alert push notification
   */
  async sendDetectionAlert(
    userId: string,
    detection: {
      id: string;
      category: string;
      confidence: number;
      senderName: string;
      chatName: string;
      accountName: string;
    },
  ) {
    const payload: PushPayload = {
      title: `Alert: ${detection.category.replace(/_/g, ' ')}`,
      body: `From ${detection.senderName} in ${detection.chatName} (${detection.accountName}) - ${detection.confidence}% confidence`,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/badge-72x72.png',
      tag: `detection-${detection.id}`,
      data: {
        detectionId: detection.id,
        url: `/detections?id=${detection.id}`,
      },
    };

    return this.sendPushToUser(userId, payload);
  }

  /**
   * Send WhatsApp disconnect alert push notification
   */
  async sendDisconnectAlert(
    userId: string,
    accountName: string,
    reason: string,
  ) {
    const payload: PushPayload = {
      title: 'WhatsApp Disconnected',
      body: `Session logged out. Open SafeGuard → Settings → System and tap "Regenerate QR Code" to reconnect.`,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/badge-72x72.png',
      tag: `disconnect-${userId}`,
      data: {
        url: '/settings',
      },
    };

    return this.sendPushToUser(userId, payload);
  }
}
