jest.mock('./whatsapp-manager.service', () => ({
  WhatsAppManagerService: class WhatsAppManagerService {},
}));

import { Test, TestingModule } from '@nestjs/testing';
import { EventEmitter } from 'events';
import { WhatsAppDisconnectAlertService } from './whatsapp-disconnect-alert.service';
import { WhatsAppManagerService } from './whatsapp-manager.service';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { ConfigService } from '../config/config.service';
import { PrismaService } from '../../database/prisma.service';

describe('WhatsAppDisconnectAlertService', () => {
  let service: WhatsAppDisconnectAlertService;
  let prisma: { whatsAppAccount: Record<string, jest.Mock> };
  let managerEvents: EventEmitter;
  let configService: { getConfig: jest.Mock };
  let notificationsService: { sendDisconnectAlert: jest.Mock };
  let notificationsGateway: { emitNotificationToUser: jest.Mock };
  let emailService: { sendDisconnectAlert: jest.Mock };

  beforeEach(async () => {
    jest.clearAllMocks();
    managerEvents = new EventEmitter();

    prisma = {
      whatsAppAccount: {
        update: jest.fn(),
        updateMany: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
      },
    };
    configService = { getConfig: jest.fn() };
    notificationsService = { sendDisconnectAlert: jest.fn() };
    notificationsGateway = { emitNotificationToUser: jest.fn() };
    emailService = { sendDisconnectAlert: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WhatsAppDisconnectAlertService,
        { provide: WhatsAppManagerService, useValue: managerEvents },
        { provide: EmailService, useValue: emailService },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: NotificationsGateway, useValue: notificationsGateway },
        { provide: ConfigService, useValue: configService },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get(WhatsAppDisconnectAlertService);
  });

  describe('handleReady', () => {
    it('clears disconnectedAt and disconnectAlertSentAt, stamps lastConnectedAt', async () => {
      prisma.whatsAppAccount.update.mockResolvedValue({});

      await service.handleReady({ accountId: 'acc-1', userId: 'user-1' });

      expect(prisma.whatsAppAccount.update).toHaveBeenCalledWith({
        where: { id: 'acc-1' },
        data: {
          disconnectedAt: null,
          disconnectAlertSentAt: null,
          lastConnectedAt: expect.any(Date),
        },
      });
    });
  });

  describe('handleDisconnected (state only)', () => {
    it('sets disconnectedAt when account was previously connected', async () => {
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 1 });

      await service.handleDisconnected({
        accountId: 'acc-1',
        userId: 'user-1',
        reason: 'connectionLost',
      });

      expect(prisma.whatsAppAccount.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'acc-1',
          disconnectedAt: null,
          lastConnectedAt: { not: null },
        },
        data: { disconnectedAt: expect.any(Date) },
      });
    });

    it('does NOT call sendAlert for non-loggedOut reasons', async () => {
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 1 });
      const sendAlertSpy = jest.spyOn(service, 'sendAlert').mockResolvedValue();

      await service.handleDisconnected({
        accountId: 'acc-1',
        userId: 'user-1',
        reason: 'connectionLost',
      });

      expect(sendAlertSpy).not.toHaveBeenCalled();
    });

    it('does not overwrite disconnectedAt when a subsequent event arrives', async () => {
      // updateMany returns count:0 because the predicate `disconnectedAt: null` matches no row
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 0 });

      await service.handleDisconnected({
        accountId: 'acc-1',
        userId: 'user-1',
        reason: 'reconnect_failed',
      });

      // The updateMany was called (with the no-op predicate), and we observed count:0
      expect(prisma.whatsAppAccount.updateMany).toHaveBeenCalledTimes(1);
      // Nothing else should happen (no alert)
    });

    it('calls sendAlert immediately when reason === "loggedOut"', async () => {
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 1 });
      const sendAlertSpy = jest.spyOn(service, 'sendAlert').mockResolvedValue();

      await service.handleDisconnected({
        accountId: 'acc-1',
        userId: 'user-1',
        reason: 'loggedOut',
      });

      expect(sendAlertSpy).toHaveBeenCalledWith('acc-1', 'user-1', 'loggedOut');
    });
  });

  describe('sendAlert', () => {
    const baseConfig = {
      notifyOnWhatsappDisconnect: true,
      enablePushAlerts: true,
      enableEmailAlerts: true,
      alertEmail: 'parent@example.com',
      gmailSenderEmail: 'sender@gmail.com',
      gmailAppPasswordSet: true,
    };

    beforeEach(() => {
      prisma.whatsAppAccount.findUnique.mockResolvedValue({ name: 'My WhatsApp' });
    });

    it('returns early when notifyOnWhatsappDisconnect is disabled and does NOT stamp', async () => {
      configService.getConfig.mockResolvedValue({ ...baseConfig, notifyOnWhatsappDisconnect: false });

      await service.sendAlert('acc-1', 'user-1', 'loggedOut');

      expect(prisma.whatsAppAccount.updateMany).not.toHaveBeenCalled();
      expect(notificationsGateway.emitNotificationToUser).not.toHaveBeenCalled();
      expect(notificationsService.sendDisconnectAlert).not.toHaveBeenCalled();
      expect(emailService.sendDisconnectAlert).not.toHaveBeenCalled();
    });

    it('stamps disconnectAlertSentAt atomically and fires all three channels', async () => {
      configService.getConfig.mockResolvedValue(baseConfig);
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 1 });

      await service.sendAlert('acc-1', 'user-1', 'loggedOut');

      expect(prisma.whatsAppAccount.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'acc-1',
          disconnectAlertSentAt: null,
          disconnectedAt: { not: null },
        },
        data: { disconnectAlertSentAt: expect.any(Date) },
      });
      expect(notificationsGateway.emitNotificationToUser).toHaveBeenCalledTimes(1);
      expect(notificationsService.sendDisconnectAlert).toHaveBeenCalledTimes(1);
      expect(emailService.sendDisconnectAlert).toHaveBeenCalledWith(
        'acc-1',
        'parent@example.com',
        expect.objectContaining({
          userId: 'user-1',
          accountName: 'My WhatsApp',
          reason: 'loggedOut',
        }),
      );
    });

    it('skips the email channel when Gmail sender is not configured', async () => {
      configService.getConfig.mockResolvedValue({
        ...baseConfig,
        gmailSenderEmail: null,
        gmailAppPasswordSet: false,
      });
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 1 });

      await service.sendAlert('acc-1', 'user-1', 'loggedOut');

      expect(notificationsService.sendDisconnectAlert).toHaveBeenCalledTimes(1);
      expect(emailService.sendDisconnectAlert).not.toHaveBeenCalled();
    });

    it('returns silently when the atomic stamp finds nothing to claim (already alerted)', async () => {
      configService.getConfig.mockResolvedValue(baseConfig);
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 0 });

      await service.sendAlert('acc-1', 'user-1', 'loggedOut');

      expect(notificationsGateway.emitNotificationToUser).not.toHaveBeenCalled();
      expect(notificationsService.sendDisconnectAlert).not.toHaveBeenCalled();
      expect(emailService.sendDisconnectAlert).not.toHaveBeenCalled();
    });

    it('continues firing other channels when one channel throws', async () => {
      configService.getConfig.mockResolvedValue(baseConfig);
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 1 });
      notificationsService.sendDisconnectAlert.mockRejectedValue(new Error('push down'));

      await expect(
        service.sendAlert('acc-1', 'user-1', 'loggedOut'),
      ).resolves.toBeUndefined();

      expect(notificationsGateway.emitNotificationToUser).toHaveBeenCalledTimes(1);
      expect(emailService.sendDisconnectAlert).toHaveBeenCalledTimes(1);
    });
  });

  describe('checkForPermanentDisconnects', () => {
    const ORIG_ENV = process.env.WHATSAPP_DISCONNECT_ALERT_DEBOUNCE_MS;

    afterEach(() => {
      if (ORIG_ENV === undefined) delete process.env.WHATSAPP_DISCONNECT_ALERT_DEBOUNCE_MS;
      else process.env.WHATSAPP_DISCONNECT_ALERT_DEBOUNCE_MS = ORIG_ENV;
    });

    it('queries with the default 30-minute threshold and isActive guard', async () => {
      delete process.env.WHATSAPP_DISCONNECT_ALERT_DEBOUNCE_MS;
      prisma.whatsAppAccount.findMany.mockResolvedValue([]);

      await service.checkForPermanentDisconnects();

      const call = prisma.whatsAppAccount.findMany.mock.calls[0][0];
      expect(call.where.disconnectAlertSentAt).toBeNull();
      expect(call.where.isActive).toBe(true);
      expect(call.where.disconnectedAt).toEqual({ lt: expect.any(Date) });

      const threshold = call.where.disconnectedAt.lt as Date;
      const ageMs = Date.now() - threshold.getTime();
      // threshold should be ~30 minutes ago (±2s for test wall-clock drift)
      expect(ageMs).toBeGreaterThanOrEqual(30 * 60 * 1000 - 2000);
      expect(ageMs).toBeLessThanOrEqual(30 * 60 * 1000 + 2000);
    });

    it('honors WHATSAPP_DISCONNECT_ALERT_DEBOUNCE_MS env override', async () => {
      process.env.WHATSAPP_DISCONNECT_ALERT_DEBOUNCE_MS = '60000'; // 1 min
      prisma.whatsAppAccount.findMany.mockResolvedValue([]);

      await service.checkForPermanentDisconnects();

      const call = prisma.whatsAppAccount.findMany.mock.calls[0][0];
      const threshold = call.where.disconnectedAt.lt as Date;
      const ageMs = Date.now() - threshold.getTime();
      expect(ageMs).toBeGreaterThanOrEqual(60 * 1000 - 2000);
      expect(ageMs).toBeLessThanOrEqual(60 * 1000 + 2000);
    });

    it('calls sendAlert exactly once per stuck account', async () => {
      prisma.whatsAppAccount.findMany.mockResolvedValue([
        { id: 'acc-1', userId: 'user-1' },
        { id: 'acc-2', userId: 'user-2' },
      ]);
      const sendAlertSpy = jest.spyOn(service, 'sendAlert').mockResolvedValue();

      await service.checkForPermanentDisconnects();

      expect(sendAlertSpy).toHaveBeenCalledTimes(2);
      expect(sendAlertSpy).toHaveBeenCalledWith('acc-1', 'user-1', 'debounce_expired');
      expect(sendAlertSpy).toHaveBeenCalledWith('acc-2', 'user-2', 'debounce_expired');
    });

    it('continues processing remaining accounts when one sendAlert throws', async () => {
      prisma.whatsAppAccount.findMany.mockResolvedValue([
        { id: 'acc-1', userId: 'user-1' },
        { id: 'acc-2', userId: 'user-2' },
      ]);
      const sendAlertSpy = jest
        .spyOn(service, 'sendAlert')
        .mockRejectedValueOnce(new Error('email transport down'))
        .mockResolvedValueOnce(undefined);

      await expect(service.checkForPermanentDisconnects()).resolves.toBeUndefined();

      expect(sendAlertSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('onModuleInit / onModuleDestroy', () => {
    it('attaches disconnected and ready listeners and starts the poller interval', () => {
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      service.onModuleInit();

      expect(managerEvents.listenerCount('disconnected')).toBe(1);
      expect(managerEvents.listenerCount('ready')).toBe(1);
      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000);
      setIntervalSpy.mockRestore();
      service.onModuleDestroy();
    });

    it('routes disconnected events through handleDisconnected', async () => {
      prisma.whatsAppAccount.updateMany.mockResolvedValue({ count: 1 });
      service.onModuleInit();

      const handleSpy = jest.spyOn(service, 'handleDisconnected');

      managerEvents.emit('disconnected', {
        accountId: 'acc-1',
        userId: 'user-1',
        reason: 'connectionLost',
      });

      // Give the listener a microtask tick to run.
      await new Promise((r) => setImmediate(r));

      expect(handleSpy).toHaveBeenCalledWith({
        accountId: 'acc-1',
        userId: 'user-1',
        reason: 'connectionLost',
      });
      service.onModuleDestroy();
    });

    it('routes ready events through handleReady', async () => {
      prisma.whatsAppAccount.update.mockResolvedValue({});
      service.onModuleInit();

      const handleSpy = jest.spyOn(service, 'handleReady');

      managerEvents.emit('ready', { accountId: 'acc-1', userId: 'user-1' });
      await new Promise((r) => setImmediate(r));

      expect(handleSpy).toHaveBeenCalledWith({
        accountId: 'acc-1',
        userId: 'user-1',
      });
      service.onModuleDestroy();
    });

    it('clears the poller interval on destroy', () => {
      const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
      service.onModuleInit();
      service.onModuleDestroy();
      expect(clearIntervalSpy).toHaveBeenCalled();
      clearIntervalSpy.mockRestore();
    });
  });

  describe('integration: full disconnect lifecycle', () => {
    it('fires exactly one alert per incident across two incidents', async () => {
      // Use a single in-memory row that mock methods read and write through.
      const row: {
        id: string;
        userId: string;
        isActive: boolean;
        lastConnectedAt: Date | null;
        disconnectedAt: Date | null;
        disconnectAlertSentAt: Date | null;
        name: string;
      } = {
        id: 'acc-1',
        userId: 'user-1',
        isActive: true,
        lastConnectedAt: new Date('2026-01-01T00:00:00Z'), // previously connected
        disconnectedAt: null,
        disconnectAlertSentAt: null,
        name: 'My WhatsApp',
      };

      prisma.whatsAppAccount.update.mockImplementation(async ({ data }: any) => {
        Object.assign(row, data);
        return { ...row };
      });
      prisma.whatsAppAccount.updateMany.mockImplementation(async ({ where, data }: any) => {
        const match =
          (where.disconnectedAt === null ? row.disconnectedAt === null : true) &&
          (where.lastConnectedAt?.not === null ? row.lastConnectedAt !== null : true) &&
          (where.disconnectAlertSentAt === null ? row.disconnectAlertSentAt === null : true) &&
          (where.disconnectedAt?.not === null ? row.disconnectedAt !== null : true);
        if (!match) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      });
      prisma.whatsAppAccount.findUnique.mockImplementation(async () => ({ name: row.name }));
      prisma.whatsAppAccount.findMany.mockImplementation(async ({ where }: any) => {
        const threshold = where.disconnectedAt.lt as Date;
        if (
          row.disconnectedAt &&
          row.disconnectedAt < threshold &&
          row.disconnectAlertSentAt === null &&
          row.isActive
        ) {
          return [{ id: row.id, userId: row.userId }];
        }
        return [];
      });
      configService.getConfig.mockResolvedValue({
        notifyOnWhatsappDisconnect: true,
        enablePushAlerts: true,
        enableEmailAlerts: true,
        alertEmail: 'p@x.com',
      });

      // Incident 1: transient disconnect, then debounce expires.
      await service.handleDisconnected({
        accountId: 'acc-1',
        userId: 'user-1',
        reason: 'connectionLost',
      });
      expect(row.disconnectedAt).not.toBeNull();
      expect(notificationsGateway.emitNotificationToUser).not.toHaveBeenCalled();

      // Simulate 31 minutes passing by rewinding disconnectedAt.
      row.disconnectedAt = new Date(Date.now() - 31 * 60 * 1000);
      await service.checkForPermanentDisconnects();
      expect(notificationsGateway.emitNotificationToUser).toHaveBeenCalledTimes(1);
      expect(row.disconnectAlertSentAt).not.toBeNull();

      // Reconnect — clears both columns.
      await service.handleReady({ accountId: 'acc-1', userId: 'user-1' });
      expect(row.disconnectedAt).toBeNull();
      expect(row.disconnectAlertSentAt).toBeNull();

      // Incident 2: loggedOut → immediate alert.
      await service.handleDisconnected({
        accountId: 'acc-1',
        userId: 'user-1',
        reason: 'loggedOut',
      });
      expect(notificationsGateway.emitNotificationToUser).toHaveBeenCalledTimes(2);
    });
  });
});
