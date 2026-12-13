// baileys is ESM-only; stub it so jest can load modules that import its types
jest.mock('baileys', () => ({
  DisconnectReason: {},
  WAMessageStubType: {},
  proto: {},
}));

import { WhatsAppManagerService } from './whatsapp-manager.service';

describe('WhatsAppManagerService new-login detection', () => {
  const accountId = 'acc-1';
  const userId = 'user-1';

  let service: WhatsAppManagerService;
  let handlers: Record<string, (update: any) => Promise<void>>;

  function createServiceWithClient() {
    const connectionManager = {
      startKeepalive: jest.fn(),
      stopKeepalive: jest.fn(),
    };
    service = new WhatsAppManagerService(
      {} as any, // configService
      {} as any, // clientLifecycle
      connectionManager as any,
      {} as any, // messageOperations
      {} as any, // groupCache
      {} as any, // contactCache
      {} as any, // channelCache
      {} as any, // profilePictureService
      { whatsAppAccount: { update: jest.fn() } } as any, // prisma
    );

    handlers = {};
    const socket = {
      ev: {
        on: (event: string, fn: (update: any) => Promise<void>) => {
          handlers[event] = fn;
        },
      },
      sendPresenceUpdate: jest.fn().mockResolvedValue(undefined),
      // no `user`: saveAccountPhoneNumber returns early
    };
    const userClient = {
      accountId,
      userId,
      socket,
      isInitialized: true,
      isAuthenticated: false,
      currentQrCode: null,
      botSentMessageIds: new Set<string>(),
      reconnectAttempts: 0,
      lastReconnectAttempt: null,
      isReconnecting: false,
      keepaliveTimer: null,
      lastKeepaliveActivity: null,
      reconnectRetryTimer: null,
    };
    (service as any).setupEventHandlers(userClient, jest.fn());
  }

  function onNewLogin(): jest.Mock {
    const spy = jest.fn();
    service.on('new-login', spy);
    return spy;
  }

  it('emits new-login when Baileys reports isNewLogin', async () => {
    createServiceWithClient();
    const spy = onNewLogin();

    await handlers['connection.update']({ connection: 'open', isNewLogin: true });

    expect(spy).toHaveBeenCalledWith({ accountId, userId });
  });

  it('emits new-login when a QR pairing precedes the open, even if isNewLogin is lost (515 restart)', async () => {
    createServiceWithClient();
    const spy = onNewLogin();

    await handlers['connection.update']({ qr: 'qr-payload' });
    // Forced reconnect after 515: fresh client object, isNewLogin is false —
    // but the manager-level QR marker survives client recreation.
    await handlers['connection.update']({ connection: 'open', isNewLogin: false });

    expect(spy).toHaveBeenCalledWith({ accountId, userId });
  });

  it('does not emit new-login for a plain reconnect (no QR, no isNewLogin)', async () => {
    createServiceWithClient();
    const spy = onNewLogin();

    await handlers['connection.update']({ connection: 'open' });

    expect(spy).not.toHaveBeenCalled();
  });

  it('consumes the QR marker: a second open after pairing does not re-emit new-login', async () => {
    createServiceWithClient();
    const spy = onNewLogin();

    await handlers['connection.update']({ qr: 'qr-payload' });
    await handlers['connection.update']({ connection: 'open', isNewLogin: false });
    await handlers['connection.update']({ connection: 'open' });

    expect(spy).toHaveBeenCalledTimes(1);
  });
});
