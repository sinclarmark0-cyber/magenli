// baileys is ESM-only; stub it so jest can load modules that import its types
jest.mock('baileys', () => ({
  DisconnectReason: {},
  WAMessageStubType: {},
  proto: {},
  getContentType: jest.fn(),
}));

import { WhatsAppHistorySyncService } from './whatsapp-history-sync.service';

describe('WhatsAppHistorySyncService', () => {
  const accountId = 'acc-1';
  const userId = 'user-1';

  let service: WhatsAppHistorySyncService;
  let manager: { on: jest.Mock; isLidJid: jest.Mock; getChatName: jest.Mock; resolveContact: jest.Mock };
  let messageService: {
    hasAnyMessages: jest.Mock;
    findChatIdsWithChatNames: jest.Mock;
    updateChatNameForChat: jest.Mock;
  };
  let contactCache: { getContact: jest.Mock; resolveContact: jest.Mock };

  function createService() {
    manager = {
      on: jest.fn(),
      isLidJid: jest.fn((jid: string) => jid.endsWith('@lid')),
      getChatName: jest.fn().mockResolvedValue(null),
      resolveContact: jest.fn().mockReturnValue(undefined),
    };
    messageService = {
      hasAnyMessages: jest.fn().mockResolvedValue(false),
      findChatIdsWithChatNames: jest.fn().mockResolvedValue([]),
      updateChatNameForChat: jest.fn().mockResolvedValue(0),
    };
    contactCache = {
      getContact: jest.fn().mockReturnValue(undefined),
      resolveContact: jest.fn().mockReturnValue(undefined),
    };
    service = new WhatsAppHistorySyncService(
      { get: jest.fn().mockReturnValue('10') } as any,
      manager as any,
      messageService as any,
      {} as any, // queueService
      contactCache as any,
    );
  }

  describe('extractChatName', () => {
    it('resolves group names via the shared manager resolver, not the bare group cache', async () => {
      createService();
      manager.getChatName.mockResolvedValue('צוות ההורים');

      const name = await (service as any).extractChatName(
        { key: {} },
        '120363@g.us',
        accountId,
      );

      expect(manager.getChatName).toHaveBeenCalledWith(accountId, '120363@g.us');
      expect(name).toBe('צוות ההורים');
    });

    it('falls back to "Group Chat" when group metadata is unavailable', async () => {
      createService();
      const name = await (service as any).extractChatName(
        { key: {} },
        '120363@g.us',
        accountId,
      );
      expect(name).toBe('Group Chat');
    });

    it('uses pushName for incoming private chats', async () => {
      createService();
      const name = await (service as any).extractChatName(
        { key: { fromMe: false }, pushName: 'Dana' },
        '972500000000@s.whatsapp.net',
        accountId,
      );
      expect(name).toBe('Dana');
    });

    it('ignores pushName for own messages and uses the contact cache', async () => {
      createService();
      contactCache.getContact.mockReturnValue({ name: 'Dana Work', notify: 'Dana' });

      const name = await (service as any).extractChatName(
        { key: { fromMe: true }, pushName: 'Me Myself' },
        '972500000000@s.whatsapp.net',
        accountId,
      );

      expect(name).toBe('Dana Work');
    });

    it('falls back to a formatted phone number when nothing resolves', async () => {
      createService();
      const name = await (service as any).extractChatName(
        { key: { fromMe: true } },
        '972500000000@s.whatsapp.net',
        accountId,
      );
      expect(name).toBe('+972500000000');
    });
  });

  describe('concurrent first-time chunks', () => {
    it('shares one state init across concurrent chunks (single per-chat cap)', async () => {
      createService();
      const chunk = [{ key: { remoteJid: 'status@broadcast' } }];

      await Promise.all([
        (service as any).handleHistorySync(accountId, userId, chunk, '0'),
        (service as any).handleHistorySync(accountId, userId, chunk, '3'),
        (service as any).handleHistorySync(accountId, userId, chunk, '3'),
      ]);

      expect(messageService.hasAnyMessages).toHaveBeenCalledTimes(1);
      expect((service as any).syncingAccounts.size).toBe(1);
      // Both later chunks must reuse the first chunk's state (not create their own)
      const state = (service as any).syncingAccounts.get(accountId);
      expect(state.totalSkipped).toBe(3);
    });

    it('skips chunks for established accounts', async () => {
      createService();
      messageService.hasAnyMessages.mockResolvedValue(true);

      await (service as any).handleHistorySync(accountId, userId, [{}], '3');

      expect((service as any).syncingAccounts.size).toBe(0);
    });
  });

  describe('backfillChatNames', () => {
    it('renames placeholder group chats via the manager resolver', async () => {
      createService();
      messageService.findChatIdsWithChatNames.mockResolvedValue(['120363@g.us']);
      manager.getChatName.mockResolvedValue('קבוצת הורים');
      messageService.updateChatNameForChat.mockResolvedValue(9);

      await (service as any).backfillChatNames(accountId);

      expect(messageService.updateChatNameForChat).toHaveBeenCalledWith(
        accountId,
        '120363@g.us',
        'קבוצת הורים',
      );
    });

    it('renames placeholder private chats from the contact cache', async () => {
      createService();
      messageService.findChatIdsWithChatNames.mockResolvedValue(['12345@lid']);
      contactCache.resolveContact.mockReturnValue({ name: 'Andrey Fomin' });

      await (service as any).backfillChatNames(accountId);

      expect(messageService.updateChatNameForChat).toHaveBeenCalledWith(
        accountId,
        '12345@lid',
        'Andrey Fomin',
      );
    });

    it('leaves chats unchanged when nothing better resolves', async () => {
      createService();
      messageService.findChatIdsWithChatNames.mockResolvedValue(['120363@g.us']);

      await (service as any).backfillChatNames(accountId);

      expect(messageService.updateChatNameForChat).not.toHaveBeenCalled();
    });
  });
});
