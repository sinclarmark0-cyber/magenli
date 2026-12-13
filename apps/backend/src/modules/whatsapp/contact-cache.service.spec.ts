import { Test, TestingModule } from '@nestjs/testing';
import { ContactCacheService } from './contact-cache.service';
import { PrismaService } from '../../database/prisma.service';

describe('ContactCacheService', () => {
  let service: ContactCacheService;
  let prisma: {
    contact: {
      findMany: jest.Mock;
      upsert: jest.Mock;
      deleteMany: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      contact: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContactCacheService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<ContactCacheService>(ContactCacheService);
  });

  it('loads contacts from database on init', async () => {
    prisma.contact.findMany.mockResolvedValue([
      {
        accountId: 'acc-1',
        contactJid: '123@lid',
        realJid: '972500000000@s.whatsapp.net',
        contactName: 'Noam',
        notify: 'Noam D',
        updatedAt: new Date(),
      },
    ]);

    await service.onModuleInit();

    expect(service.getContact('acc-1', '123@lid')).toEqual({
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
      notify: 'Noam D',
    });
  });

  it('returns undefined for unknown JID', () => {
    expect(service.getContact('acc-1', 'unknown@lid')).toBeUndefined();
  });

  it('persists a contact and updates in-memory cache', async () => {
    await service.setContact('acc-1', '123@lid', {
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
    });

    expect(service.getContact('acc-1', '123@lid')).toEqual({
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
    });
    expect(prisma.contact.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          accountId_contactJid: { accountId: 'acc-1', contactJid: '123@lid' },
        },
        create: expect.objectContaining({
          accountId: 'acc-1',
          contactJid: '123@lid',
          realJid: '972500000000@s.whatsapp.net',
          contactName: 'Noam',
          notify: undefined,
        }),
      }),
    );
  });

  it('bulk sets contacts', async () => {
    await service.bulkSetContacts('acc-1', [
      {
        contactJid: '123@lid',
        realJid: '972500000000@s.whatsapp.net',
        name: 'Noam',
      },
      {
        contactJid: '972500000000@s.whatsapp.net',
        realJid: '972500000000@s.whatsapp.net',
        name: 'Noam',
      },
    ]);

    expect(service.getContact('acc-1', '123@lid')).toEqual({
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
    });
    expect(service.getContact('acc-1', '972500000000@s.whatsapp.net')).toEqual({
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
    });
    expect(prisma.contact.upsert).toHaveBeenCalledTimes(2);
  });

  it('updates LID mapping', async () => {
    await service.setContact('acc-1', '123@lid', {
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
    });

    await service.updateLidMapping('acc-1', '123@lid', '972500000000@s.whatsapp.net');

    expect(service.getContact('acc-1', '123@lid')).toEqual({
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
    });
    expect(service.getContact('acc-1', '972500000000@s.whatsapp.net')).toEqual({
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
    });
  });

  it('updates contact info', async () => {
    await service.setContact('acc-1', '972500000000@s.whatsapp.net', {
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
    });

    await service.updateContactInfo('acc-1', '972500000000@s.whatsapp.net', {
      notify: 'Noam D',
    });

    expect(service.getContact('acc-1', '972500000000@s.whatsapp.net')).toEqual({
      jid: '972500000000@s.whatsapp.net',
      name: 'Noam',
      notify: 'Noam D',
    });
  });

  it('clears account cache', async () => {
    await service.setContact('acc-1', '123@lid', { jid: '972500000000@s.whatsapp.net', name: 'Noam' });
    await service.setContact('acc-2', '123@lid', { jid: '972500000000@s.whatsapp.net', name: 'Noam' });
    prisma.contact.deleteMany.mockResolvedValue({ count: 1 });

    const count = await service.clearAccountCache('acc-1');

    expect(count).toBe(1);
    expect(service.getContact('acc-1', '123@lid')).toBeUndefined();
    expect(service.getContact('acc-2', '123@lid')).toBeDefined();
  });
});
