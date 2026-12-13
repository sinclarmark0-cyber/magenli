// baileys is ESM-only; stub it so jest can load modules that import its types
jest.mock('baileys', () => ({
  DisconnectReason: {},
  WAMessageStubType: {},
  proto: {},
}));

import { WhatsAppManagerService } from './whatsapp-manager.service';

describe('WhatsAppManagerService.resolveLidToPn', () => {
  const accountId = 'acc-1';
  const userId = 'user-1';
  const lid = '99445806993549@lid';
  const pn = '972500000000@s.whatsapp.net';

  let contactCache: { resolveContact: jest.Mock; updateLidMapping: jest.Mock };
  let service: WhatsAppManagerService;

  function createService(socket?: any) {
    contactCache = {
      resolveContact: jest.fn(),
      updateLidMapping: jest.fn().mockResolvedValue(undefined),
    };
    service = new WhatsAppManagerService(
      {} as any, // configService
      {} as any, // clientLifecycle
      {} as any, // connectionManager
      {} as any, // messageOperations
      {} as any, // groupCache
      contactCache as any,
      {} as any, // channelCache
      {} as any, // profilePictureService
      {} as any, // prisma
    );
    if (socket) {
      (service as any).accountClients.set(accountId, { socket });
    }
  }

  it('returns null for non-LID JIDs', async () => {
    createService();
    contactCache.resolveContact.mockReturnValue({ jid: pn });

    await expect(service.resolveLidToPn(accountId, userId, pn)).resolves.toBeNull();
    expect(contactCache.resolveContact).not.toHaveBeenCalled();
  });

  it('returns cached JID without touching the socket', async () => {
    const getPNForLID = jest.fn();
    createService({ signalRepository: { lidMapping: { getPNForLID } } });
    contactCache.resolveContact.mockReturnValue({ jid: pn });

    await expect(service.resolveLidToPn(accountId, userId, lid)).resolves.toBe(pn);
    expect(getPNForLID).not.toHaveBeenCalled();
    expect(contactCache.updateLidMapping).not.toHaveBeenCalled();
  });

  it('resolves via Baileys lidMapping and backfills the contact cache', async () => {
    const getPNForLID = jest.fn().mockResolvedValue(pn);
    createService({ signalRepository: { lidMapping: { getPNForLID } } });
    contactCache.resolveContact.mockReturnValue(undefined);

    await expect(service.resolveLidToPn(accountId, userId, lid)).resolves.toBe(pn);
    expect(getPNForLID).toHaveBeenCalledWith(lid);
    expect(contactCache.updateLidMapping).toHaveBeenCalledWith(accountId, lid, pn);
  });

  it('strips the device suffix from device-qualified PN JIDs', async () => {
    const getPNForLID = jest.fn().mockResolvedValue('972500000000:0@s.whatsapp.net');
    createService({ signalRepository: { lidMapping: { getPNForLID } } });
    contactCache.resolveContact.mockReturnValue(undefined);

    await expect(service.resolveLidToPn(accountId, userId, lid)).resolves.toBe(pn);
    expect(contactCache.updateLidMapping).toHaveBeenCalledWith(accountId, lid, pn);
  });

  it('returns null when lidMapping has no mapping', async () => {
    const getPNForLID = jest.fn().mockResolvedValue(null);
    createService({ signalRepository: { lidMapping: { getPNForLID } } });
    contactCache.resolveContact.mockReturnValue(undefined);

    await expect(service.resolveLidToPn(accountId, userId, lid)).resolves.toBeNull();
    expect(contactCache.updateLidMapping).not.toHaveBeenCalled();
  });

  it('returns null when no socket is connected', async () => {
    createService();
    contactCache.resolveContact.mockReturnValue(undefined);

    await expect(service.resolveLidToPn(accountId, userId, lid)).resolves.toBeNull();
  });

  it('returns null when lidMapping lookup throws', async () => {
    const getPNForLID = jest.fn().mockRejectedValue(new Error('boom'));
    createService({ signalRepository: { lidMapping: { getPNForLID } } });
    contactCache.resolveContact.mockReturnValue(undefined);

    await expect(service.resolveLidToPn(accountId, userId, lid)).resolves.toBeNull();
  });
});
