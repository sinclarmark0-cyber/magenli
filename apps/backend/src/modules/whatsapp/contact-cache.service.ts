import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { CachedContact } from './whatsapp-client.types';

interface CacheEntry extends CachedContact {
  updatedAt: Date;
}

@Injectable()
export class ContactCacheService implements OnModuleInit {
  private readonly logger = new Logger(ContactCacheService.name);

  // In-memory cache: Map<accountId:contactJid, CacheEntry>
  private cache = new Map<string, CacheEntry>();

  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    await this.loadCacheFromDatabase();
  }

  private async loadCacheFromDatabase(): Promise<void> {
    try {
      const entries = await this.prisma.contact.findMany();
      for (const entry of entries) {
        const key = this.getCacheKey(entry.accountId, entry.contactJid);
        this.cache.set(key, {
          jid: entry.realJid ?? undefined,
          name: entry.contactName ?? undefined,
          notify: entry.notify ?? undefined,
          updatedAt: entry.updatedAt,
        });
      }
      this.logger.log(`Loaded ${entries.length} contacts into cache`);
    } catch (error: any) {
      this.logger.error(`Failed to load contact cache from database: ${error.message}`);
    }
  }

  private getCacheKey(accountId: string, contactJid: string): string {
    return `${accountId}:${contactJid}`;
  }

  getContact(accountId: string, contactJid: string): CachedContact | undefined {
    const key = this.getCacheKey(accountId, contactJid);
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    const { updatedAt, ...contact } = entry;
    return contact;
  }

  resolveContact(accountId: string, lidOrJid: string): CachedContact | undefined {
    return this.getContact(accountId, lidOrJid);
  }

  async setContact(
    accountId: string,
    contactJid: string,
    contact: CachedContact,
  ): Promise<void> {
    const key = this.getCacheKey(accountId, contactJid);
    const now = new Date();

    this.cache.set(key, {
      ...contact,
      updatedAt: now,
    });

    this.persistToDatabase(accountId, contactJid, contact).catch((error) => {
      this.logger.error(`Failed to persist contact cache to database: ${error.message}`);
    });

    this.logger.debug(`Cached contact for ${contactJid}: "${contact.name ?? contact.notify ?? contact.jid ?? 'unknown'}"`);
  }

  async bulkSetContacts(
    accountId: string,
    contacts: Array<{ contactJid: string; realJid?: string; name?: string; notify?: string }>,
  ): Promise<void> {
    const now = new Date();

    for (const contact of contacts) {
      const key = this.getCacheKey(accountId, contact.contactJid);
      this.cache.set(key, {
        jid: contact.realJid,
        name: contact.name,
        notify: contact.notify,
        updatedAt: now,
      });
    }

    await Promise.all(
      contacts.map((contact) =>
        this.persistToDatabase(accountId, contact.contactJid, {
          jid: contact.realJid,
          name: contact.name,
          notify: contact.notify,
        }).catch((error) => {
          this.logger.error(`Failed to persist contact ${contact.contactJid}: ${error.message}`);
        }),
      ),
    );

    this.logger.log(`Bulk cached ${contacts.length} contacts for account ${accountId}`);
  }

  private async persistToDatabase(
    accountId: string,
    contactJid: string,
    contact: CachedContact,
  ): Promise<void> {
    await this.prisma.contact.upsert({
      where: {
        accountId_contactJid: {
          accountId,
          contactJid,
        },
      },
      update: {
        realJid: contact.jid,
        contactName: contact.name,
        notify: contact.notify,
        updatedAt: new Date(),
      },
      create: {
        accountId,
        contactJid,
        realJid: contact.jid,
        contactName: contact.name,
        notify: contact.notify,
      },
    });
  }

  async updateLidMapping(
    accountId: string,
    lid: string,
    realJid: string,
  ): Promise<void> {
    const existing = this.getContact(accountId, lid);
    const contact: CachedContact = {
      jid: realJid,
      name: existing?.name,
      notify: existing?.notify,
    };

    await this.setContact(accountId, lid, contact);

    // Also ensure the real JID itself is cached with the same metadata
    const realExisting = this.getContact(accountId, realJid);
    if (!realExisting) {
      await this.setContact(accountId, realJid, contact);
    }
  }

  async updateContactInfo(
    accountId: string,
    contactJid: string,
    partial: { name?: string; notify?: string },
  ): Promise<void> {
    const existing = this.getContact(accountId, contactJid);
    if (!existing && !partial.name && !partial.notify) {
      return;
    }

    const updated: CachedContact = {
      jid: existing?.jid,
      name: partial.name ?? existing?.name,
      notify: partial.notify ?? existing?.notify,
    };

    await this.setContact(accountId, contactJid, updated);
  }

  async clearAccountCache(accountId: string): Promise<number> {
    const result = await this.prisma.contact.deleteMany({
      where: { accountId },
    });

    const keysToDelete: string[] = [];
    for (const key of this.cache.keys()) {
      const keyAccountId = key.split(':')[0];
      if (keyAccountId === accountId) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      this.cache.delete(key);
    }

    this.logger.log(`Cleared contact cache for account ${accountId}: ${result.count} entries`);
    return result.count;
  }
}
