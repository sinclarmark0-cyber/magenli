import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

interface ChannelCacheEntry {
  channelName: string;
  updatedAt: Date;
}

@Injectable()
export class ChannelCacheService implements OnModuleInit {
  private readonly logger = new Logger(ChannelCacheService.name);

  // In-memory cache: Map<accountId:channelJid, ChannelCacheEntry>
  private cache = new Map<string, ChannelCacheEntry>();

  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    await this.loadCacheFromDatabase();
  }

  /**
   * Load all cached channel names from database into memory
   */
  private async loadCacheFromDatabase(): Promise<void> {
    try {
      const entries = await this.prisma.channelCache.findMany();
      for (const entry of entries) {
        const key = this.getCacheKey(entry.accountId, entry.channelJid);
        this.cache.set(key, {
          channelName: entry.channelName,
          updatedAt: entry.updatedAt,
        });
      }
      this.logger.log(`Loaded ${entries.length} channel names into cache`);
    } catch (error) {
      this.logger.error(`Failed to load channel cache from database: ${error.message}`);
    }
  }

  /**
   * Get cache key for a channel
   */
  private getCacheKey(accountId: string, channelJid: string): string {
    return `${accountId}:${channelJid}`;
  }

  /**
   * Get all cached channels for an account
   */
  async getChannelsForAccount(accountId: string) {
    return this.prisma.channelCache.findMany({
      where: { accountId },
      orderBy: { channelName: 'asc' },
    });
  }

  /**
   * Get cached channel name
   */
  getChannelName(accountId: string, channelJid: string): string | null {
    const key = this.getCacheKey(accountId, channelJid);
    const entry = this.cache.get(key);
    return entry ? entry.channelName : null;
  }

  /**
   * Set/update cached channel name
   */
  async setChannelName(accountId: string, channelJid: string, channelName: string): Promise<void> {
    const key = this.getCacheKey(accountId, channelJid);
    const now = new Date();

    // Update in-memory cache immediately
    this.cache.set(key, {
      channelName,
      updatedAt: now,
    });

    // Persist to database (async, don't block)
    this.persistToDatabase(accountId, channelJid, channelName).catch((error) => {
      this.logger.error(`Failed to persist channel cache to database: ${error.message}`);
    });

    this.logger.debug(`Cached channel name for ${channelJid}: "${channelName}"`);
  }

  /**
   * Persist cache entry to database
   */
  private async persistToDatabase(
    accountId: string,
    channelJid: string,
    channelName: string,
  ): Promise<void> {
    await this.prisma.channelCache.upsert({
      where: {
        accountId_channelJid: {
          accountId,
          channelJid,
        },
      },
      update: {
        channelName,
        updatedAt: new Date(),
      },
      create: {
        accountId,
        channelJid,
        channelName,
      },
    });
  }

  /**
   * Remove cached entry for a channel (e.g., when unfollowing)
   */
  async removeChannel(accountId: string, channelJid: string): Promise<void> {
    const key = this.getCacheKey(accountId, channelJid);
    this.cache.delete(key);

    try {
      await this.prisma.channelCache.delete({
        where: {
          accountId_channelJid: {
            accountId,
            channelJid,
          },
        },
      });
      this.logger.debug(`Removed channel ${channelJid} from cache for account ${accountId}`);
    } catch (error) {
      if (!error.message?.includes('Record to delete does not exist')) {
        this.logger.error(`Failed to delete channel cache entry: ${error.message}`);
      }
    }
  }

  /**
   * Clear all cache entries for an account
   */
  async clearAccountCache(accountId: string): Promise<number> {
    // Clear in-memory cache
    const keysToDelete: string[] = [];
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${accountId}:`)) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      this.cache.delete(key);
    }

    // Clear database entries
    const result = await this.prisma.channelCache.deleteMany({
      where: { accountId },
    });

    this.logger.log(`Cleared channel cache for account ${accountId}: ${result.count} entries`);
    return result.count;
  }
}
