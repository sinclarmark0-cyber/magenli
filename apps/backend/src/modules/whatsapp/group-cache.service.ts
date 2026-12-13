import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

interface CacheEntry {
  groupName: string;
  updatedAt: Date;
}

@Injectable()
export class GroupCacheService implements OnModuleInit {
  private readonly logger = new Logger(GroupCacheService.name);

  // In-memory cache: Map<accountId:groupJid, CacheEntry>
  private cache = new Map<string, CacheEntry>();

  // Cache entries older than this are considered stale (24 hours)
  private readonly STALE_THRESHOLD_MS = 24 * 60 * 60 * 1000;

  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    await this.loadCacheFromDatabase();
  }

  /**
   * Load all cached group names from database into memory
   */
  private async loadCacheFromDatabase(): Promise<void> {
    try {
      const entries = await this.prisma.groupCache.findMany();
      for (const entry of entries) {
        const key = this.getCacheKey(entry.accountId, entry.groupJid);
        this.cache.set(key, {
          groupName: entry.groupName,
          updatedAt: entry.updatedAt,
        });
      }
      this.logger.log(`Loaded ${entries.length} group names into cache`);
    } catch (error) {
      this.logger.error(`Failed to load group cache from database: ${error.message}`);
    }
  }

  /**
   * Get cache key for a group
   */
  private getCacheKey(accountId: string, groupJid: string): string {
    return `${accountId}:${groupJid}`;
  }

  /**
   * Get cached group name
   * Returns null if not cached or if cache is stale
   */
  getGroupName(accountId: string, groupJid: string): string | null {
    const key = this.getCacheKey(accountId, groupJid);
    const entry = this.cache.get(key);

    if (!entry) {
      return null;
    }

    // Check if entry is stale
    const age = Date.now() - entry.updatedAt.getTime();
    if (age > this.STALE_THRESHOLD_MS) {
      this.logger.debug(`Cache entry for ${groupJid} is stale (${Math.round(age / 1000 / 60)} minutes old)`);
      // Still return the stale value - caller can decide to refresh
      // This provides a fallback while refreshing in background
    }

    return entry.groupName;
  }

  /**
   * Check if a group name is cached (regardless of staleness)
   */
  hasCachedName(accountId: string, groupJid: string): boolean {
    const key = this.getCacheKey(accountId, groupJid);
    return this.cache.has(key);
  }

  /**
   * Check if cached entry is stale
   */
  isStale(accountId: string, groupJid: string): boolean {
    const key = this.getCacheKey(accountId, groupJid);
    const entry = this.cache.get(key);

    if (!entry) {
      return true;
    }

    const age = Date.now() - entry.updatedAt.getTime();
    return age > this.STALE_THRESHOLD_MS;
  }

  /**
   * Set/update cached group name
   * Updates both in-memory cache and database
   */
  async setGroupName(accountId: string, groupJid: string, groupName: string): Promise<void> {
    const key = this.getCacheKey(accountId, groupJid);
    const now = new Date();

    // Update in-memory cache immediately
    this.cache.set(key, {
      groupName,
      updatedAt: now,
    });

    // Persist to database (async, don't block)
    this.persistToDatabase(accountId, groupJid, groupName).catch((error) => {
      this.logger.error(`Failed to persist group cache to database: ${error.message}`);
    });

    this.logger.debug(`Cached group name for ${groupJid}: "${groupName}"`);
  }

  /**
   * Persist cache entry to database
   */
  private async persistToDatabase(
    accountId: string,
    groupJid: string,
    groupName: string,
  ): Promise<void> {
    await this.prisma.groupCache.upsert({
      where: {
        accountId_groupJid: {
          accountId,
          groupJid,
        },
      },
      update: {
        groupName,
        updatedAt: new Date(),
      },
      create: {
        accountId,
        groupJid,
        groupName,
      },
    });
  }

  /**
   * Bulk update group names (useful when loading all groups on connection)
   */
  async bulkSetGroupNames(
    accountId: string,
    groups: Array<{ jid: string; name: string }>,
  ): Promise<void> {
    const now = new Date();

    // Update in-memory cache
    for (const group of groups) {
      const key = this.getCacheKey(accountId, group.jid);
      this.cache.set(key, {
        groupName: group.name,
        updatedAt: now,
      });
    }

    // Persist all to database (in parallel)
    await Promise.all(
      groups.map((group) =>
        this.persistToDatabase(accountId, group.jid, group.name).catch((error) => {
          this.logger.error(`Failed to persist group ${group.jid}: ${error.message}`);
        }),
      ),
    );

    this.logger.log(`Bulk cached ${groups.length} group names for account ${accountId}`);
  }

  /**
   * Remove cached entry for a group (e.g., when leaving a group)
   */
  async removeGroupName(accountId: string, groupJid: string): Promise<void> {
    const key = this.getCacheKey(accountId, groupJid);
    this.cache.delete(key);

    try {
      await this.prisma.groupCache.delete({
        where: {
          accountId_groupJid: {
            accountId,
            groupJid,
          },
        },
      });
    } catch (error) {
      // Ignore "not found" errors
      if (!error.message?.includes('Record to delete does not exist')) {
        this.logger.error(`Failed to delete group cache entry: ${error.message}`);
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
    const result = await this.prisma.groupCache.deleteMany({
      where: { accountId },
    });

    this.logger.log(`Cleared group cache for account ${accountId}: ${result.count} entries`);
    return result.count;
  }

  /**
   * Get cache statistics
   */
  getStats(): { totalEntries: number; staleEntries: number } {
    let staleCount = 0;
    const now = Date.now();

    for (const entry of this.cache.values()) {
      if (now - entry.updatedAt.getTime() > this.STALE_THRESHOLD_MS) {
        staleCount++;
      }
    }

    return {
      totalEntries: this.cache.size,
      staleEntries: staleCount,
    };
  }
}
