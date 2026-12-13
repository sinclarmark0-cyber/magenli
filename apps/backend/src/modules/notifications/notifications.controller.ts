import {
  Controller,
  Post,
  Delete,
  Get,
  Body,
  Headers,
  UseGuards,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { CurrentUser } from '../../auth/user.decorator';
import { NotificationsService, PushPayload } from './notifications.service';
import { NotificationsGateway } from './notifications.gateway';
import {
  CreatePushSubscriptionDto,
  DeletePushSubscriptionDto,
} from './dto/push-subscription.dto';

@Controller('notifications')
export class NotificationsController {
  private readonly logger = new Logger(NotificationsController.name);

  constructor(
    private notificationsService: NotificationsService,
    private notificationsGateway: NotificationsGateway,
  ) {}

  /**
   * Get VAPID public key for frontend to create push subscription
   */
  @Get('vapid-key')
  getVapidKey() {
    const key = this.notificationsService.getVapidPublicKey();
    return {
      publicKey: key,
      enabled: this.notificationsService.isPushEnabled(),
    };
  }

  /**
   * Subscribe to push notifications
   */
  @UseGuards(JwtAuthGuard)
  @Post('push/subscribe')
  async subscribe(
    @CurrentUser() user: { userId: string },
    @Body() dto: CreatePushSubscriptionDto,
  ) {
    const subscription = await this.notificationsService.subscribe(
      user.userId,
      dto,
    );
    this.logger.log(`User ${user.userId} subscribed to push notifications`);
    return {
      success: true,
      subscriptionId: subscription.id,
    };
  }

  /**
   * Unsubscribe from push notifications
   */
  @UseGuards(JwtAuthGuard)
  @Delete('push/unsubscribe')
  async unsubscribe(
    @CurrentUser() user: { userId: string },
    @Body() dto: DeletePushSubscriptionDto,
  ) {
    return this.notificationsService.unsubscribe(user.userId, dto.endpoint);
  }

  /**
   * Get user's push subscriptions
   */
  @UseGuards(JwtAuthGuard)
  @Get('push/subscriptions')
  async getSubscriptions(@CurrentUser() user: { userId: string }) {
    const subscriptions = await this.notificationsService.getUserSubscriptions(
      user.userId,
    );
    return {
      count: subscriptions.length,
      subscriptions,
    };
  }

  /**
   * Check notification status (push enabled, websocket connected)
   */
  @UseGuards(JwtAuthGuard)
  @Get('status')
  async getStatus(@CurrentUser() user: { userId: string }) {
    const subscriptions = await this.notificationsService.getUserSubscriptions(
      user.userId,
    );
    const wsConnections = this.notificationsGateway.getUserConnectionCount(
      user.userId,
    );

    return {
      pushEnabled: this.notificationsService.isPushEnabled(),
      pushSubscriptions: subscriptions.length,
      websocketConnections: wsConnections,
      isOnline: wsConnections > 0,
    };
  }

  /**
   * Internal endpoint for worker to send push notifications
   * Protected by INTERNAL_API_KEY
   */
  @Post('internal/send-push')
  async internalSendPush(
    @Headers('x-internal-api-key') apiKey: string,
    @Body()
    body: {
      userId: string;
      title: string;
      body: string;
      detectionId?: string;
      accountName?: string;
      senderName?: string;
      chatName?: string;
      category?: string;
      confidence?: number;
    },
  ) {
    const internalApiKey = process.env.INTERNAL_API_KEY;
    if (!internalApiKey || apiKey !== internalApiKey) {
      throw new UnauthorizedException('Invalid internal API key');
    }

    // Send push notification
    const payload: PushPayload = {
      title: body.title,
      body: body.body,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/badge-72x72.png',
      tag: body.detectionId ? `detection-${body.detectionId}` : undefined,
      data: {
        detectionId: body.detectionId,
        url: body.detectionId ? `/detections?id=${body.detectionId}` : '/',
      },
    };

    const pushResult = await this.notificationsService.sendPushToUser(
      body.userId,
      payload,
    );

    // Also emit via WebSocket for real-time UI update
    if (body.detectionId) {
      this.notificationsGateway.emitDetectionToUser(body.userId, {
        id: body.detectionId,
        category: body.category || 'UNKNOWN',
        confidence: body.confidence || 0,
        senderName: body.senderName || 'Unknown',
        chatName: body.chatName || 'Unknown',
        accountId: '', // Not needed for notification display
        accountName: body.accountName || 'Unknown Account',
        timestamp: new Date().toISOString(),
      });
    }

    return {
      success: true,
      push: pushResult,
      websocketOnline: this.notificationsGateway.isUserOnline(body.userId),
    };
  }
}
