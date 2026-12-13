import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { WhatsAppManagerService } from './whatsapp-manager.service';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { ConfigService } from '../config/config.service';
import { PrismaService } from '../../database/prisma.service';

/**
 * Listens to WhatsApp disconnect events and sends alerts via email,
 * push notification, and WebSocket.
 */
@Injectable()
export class WhatsAppDisconnectAlertService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsAppDisconnectAlertService.name);
  private pollerInterval: NodeJS.Timeout | null = null;

  constructor(
    private whatsappManager: WhatsAppManagerService,
    private emailService: EmailService,
    private notificationsService: NotificationsService,
    private notificationsGateway: NotificationsGateway,
    private configService: ConfigService,
    private prisma: PrismaService,
  ) {}

  onModuleInit() {
    this.whatsappManager.on('disconnected', (payload: {
      accountId: string;
      userId: string;
      reason: string;
    }) => {
      this.handleDisconnected(payload).catch((err: any) =>
        this.logger.error(`handleDisconnected failed for ${payload.accountId}: ${err.message}`),
      );
    });

    this.whatsappManager.on('ready', (payload: { accountId: string; userId: string }) => {
      this.handleReady(payload).catch((err: any) =>
        this.logger.error(`handleReady failed for ${payload.accountId}: ${err.message}`),
      );
    });

    this.pollerInterval = setInterval(() => {
      this.checkForPermanentDisconnects().catch((err: any) =>
        this.logger.error(`Poller tick failed: ${err.message}`),
      );
    }, 60_000);

    this.logger.log('WhatsAppDisconnectAlertService initialized');
  }

  onModuleDestroy() {
    if (this.pollerInterval) {
      clearInterval(this.pollerInterval);
      this.pollerInterval = null;
    }
  }

  async handleReady(payload: { accountId: string; userId: string }): Promise<void> {
    await this.prisma.whatsAppAccount.update({
      where: { id: payload.accountId },
      data: {
        disconnectedAt: null,
        disconnectAlertSentAt: null,
        lastConnectedAt: new Date(),
      },
    });
  }

  async handleDisconnected(payload: {
    accountId: string;
    userId: string;
    reason: string;
  }): Promise<void> {
    await this.prisma.whatsAppAccount.updateMany({
      where: {
        id: payload.accountId,
        disconnectedAt: null,
        lastConnectedAt: { not: null },
      },
      data: { disconnectedAt: new Date() },
    });

    if (payload.reason === 'loggedOut') {
      await this.sendAlert(payload.accountId, payload.userId, 'loggedOut');
    }
  }

  async checkForPermanentDisconnects(): Promise<void> {
    const debounceMs = parseInt(
      process.env.WHATSAPP_DISCONNECT_ALERT_DEBOUNCE_MS || '1800000',
      10,
    );
    const threshold = new Date(Date.now() - debounceMs);

    const stuck = await this.prisma.whatsAppAccount.findMany({
      where: {
        disconnectedAt: { lt: threshold },
        disconnectAlertSentAt: null,
        isActive: true,
      },
      select: { id: true, userId: true },
    });

    for (const acc of stuck) {
      await this.sendAlert(acc.id, acc.userId, 'debounce_expired').catch((err: any) =>
        this.logger.error(`Debounced alert failed for ${acc.id}: ${err.message}`),
      );
    }
  }

  async sendAlert(accountId: string, userId: string, reason: string): Promise<void> {
    const config = await this.configService.getConfig(accountId);
    if (!config?.notifyOnWhatsappDisconnect) return;

    const claimed = await this.prisma.whatsAppAccount.updateMany({
      where: {
        id: accountId,
        disconnectAlertSentAt: null,
        disconnectedAt: { not: null },
      },
      data: { disconnectAlertSentAt: new Date() },
    });
    if (claimed.count === 0) return;

    const account = await this.prisma.whatsAppAccount.findUnique({
      where: { id: accountId },
      select: { name: true },
    });
    const accountName = account?.name || 'Unknown Account';

    try {
      this.notificationsGateway.emitNotificationToUser(userId, {
        type: 'warning',
        title: 'WhatsApp Disconnected',
        message:
          'Your WhatsApp session was logged out. Go to Settings → System and tap "Regenerate QR Code" to reconnect.',
        data: { accountId, reason, url: '/settings' },
      });
    } catch (err: any) {
      this.logger.error(`WebSocket alert failed for ${accountId}: ${err.message}`);
    }

    if (config.enablePushAlerts) {
      try {
        await this.notificationsService.sendDisconnectAlert(userId, accountName, reason);
      } catch (err: any) {
        this.logger.error(`Push alert failed for ${accountId}: ${err.message}`);
      }
    }

    if (
      config.enableEmailAlerts &&
      config.alertEmail &&
      config.gmailSenderEmail &&
      config.gmailAppPasswordSet
    ) {
      try {
        await this.emailService.sendDisconnectAlert(
          accountId,
          config.alertEmail,
          { userId, accountName, reason, timestamp: new Date() },
        );
      } catch (err: any) {
        this.logger.error(`Email alert failed for ${accountId}: ${err.message}`);
      }
    }
  }
}
