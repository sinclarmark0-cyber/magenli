import { Injectable, Logger, forwardRef } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { WhatsAppManagerService } from './whatsapp-manager.service';
import { WhatsAppMessageOperationsService } from './whatsapp-message-operations.service';
import { ProfilePictureStorageService } from '../profile-picture-storage/profile-picture-storage.service';
import { PrismaService } from '../../database/prisma.service';

/** Check if JID is a LID (Linked ID) - an anonymous WhatsApp identifier */
function isLidJid(jid: string): boolean {
  return !!jid && jid.endsWith('@lid');
}

interface CachedProfilePicture {
  data: Buffer;
  contentType: string;
  fetchedAt: number;
  version?: number;
}

/** Marker for JIDs where no profile picture is available (negative cache) */
interface NegativeCacheEntry {
  fetchedAt: number;
}

/**
 * Service for fetching and caching WhatsApp profile pictures.
 * Uses persistent storage (ProfilePictureStorageService) as source of truth,
 * in-memory LRU cache for hot path, and negative cache for JIDs with no picture.
 */
@Injectable()
export class ProfilePictureService {
  private readonly logger = new Logger(ProfilePictureService.name);

  // In-memory cache: key = "accountId:jid"
  private readonly cache = new Map<string, CachedProfilePicture>();

  // Negative cache for JIDs with no profile picture
  private readonly negativeCache = new Map<string, NegativeCacheEntry>();

  private readonly MAX_CACHE_SIZE = 200;
  private readonly CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
  private readonly NEGATIVE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
  private readonly MAX_NEGATIVE_CACHE_SIZE = 500;

  constructor(
    @Inject(forwardRef(() => WhatsAppManagerService))
    private readonly whatsappManagerService: WhatsAppManagerService,
    private readonly whatsappMessageOperations: WhatsAppMessageOperationsService,
    private readonly profilePictureStorage: ProfilePictureStorageService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Get profile picture (binary + contentType). Tries persistent storage, then memory cache, then fetches from WhatsApp and stores.
   * Resolves LID JIDs to real JIDs before lookup.
   */
  async getProfilePicture(
    accountId: string,
    userId: string,
    jid: string,
  ): Promise<{ data: Buffer; contentType: string } | null> {
    const withVersion = await this.getProfilePictureWithVersion(accountId, userId, jid);
    return withVersion ? { data: withVersion.data, contentType: withVersion.contentType } : null;
  }

  /**
   * Resolve LID JID to real JID if possible. Returns the original JID if resolution fails.
   */
  private async resolveLidJid(accountId: string, userId: string, jid: string): Promise<string> {
    if (!isLidJid(jid)) {
      return jid;
    }
    try {
      const resolved = this.whatsappManagerService.resolveContact(accountId, jid);
      this.logger.debug(`resolveContact for ${jid}: ${resolved ? JSON.stringify(resolved) : 'undefined'}`);
      if (resolved?.jid) {
        this.logger.debug(`Resolved LID ${jid} to ${resolved.jid}`);
        // Clear negative cache for the LID since we now have a resolved JID
        const lidCacheKey = `${accountId}:${jid}`;
        this.negativeCache.delete(lidCacheKey);
        return resolved.jid;
      }
      this.logger.debug(`LID ${jid} not found in contact cache, using original JID`);
    } catch (error: any) {
      this.logger.debug(`Failed to resolve LID ${jid}: ${error.message}`);
    }
    // Fallback: Baileys' own lidMapping store (learned from message traffic
    // without emitting events, so the contact cache can miss while Baileys
    // already knows the mapping)
    try {
      const pnJid = await this.whatsappManagerService.resolveLidToPn(accountId, userId, jid);
      if (pnJid) {
        this.logger.debug(`Resolved LID ${jid} to ${pnJid} via Baileys lidMapping`);
        // Clear negative cache for the LID since we now have a resolved JID
        const lidCacheKey = `${accountId}:${jid}`;
        this.negativeCache.delete(lidCacheKey);
        return pnJid;
      }
    } catch (error: any) {
      this.logger.debug(`lidMapping fallback failed for ${jid}: ${error.message}`);
    }
    // Return original JID if resolution fails
    return jid;
  }

  /**
   * Get profile picture with version/ETag for cache headers. Prefers persistent storage so version is available.
   * Resolves LID JIDs to real JIDs before lookup.
   * Also tries the original JID first (in case picture was stored under LID before resolution was available).
   */
  async getProfilePictureWithVersion(
    accountId: string,
    userId: string,
    jid: string,
  ): Promise<{ data: Buffer; contentType: string; version: number } | null> {
    // 1. Persistent storage first - try original JID (in case it was stored under LID)
    const fromStorageOriginal = await this.profilePictureStorage.getBuffer(accountId, jid);
    if (fromStorageOriginal) {
      const cacheKey = `${accountId}:${jid}`;
      this.setMemoryCache(cacheKey, fromStorageOriginal.data, fromStorageOriginal.contentType, fromStorageOriginal.version);
      return {
        data: fromStorageOriginal.data,
        contentType: fromStorageOriginal.contentType,
        version: fromStorageOriginal.version,
      };
    }

    // 2. Resolve LID JID to real JID if needed and try again
    const resolvedJid = await this.resolveLidJid(accountId, userId, jid);
    const cacheKey = `${accountId}:${resolvedJid}`;

    // If resolved JID is different from original, try looking up by resolved JID
    if (resolvedJid !== jid) {
      const fromStorageResolved = await this.profilePictureStorage.getBuffer(accountId, resolvedJid);
      if (fromStorageResolved) {
        this.setMemoryCache(cacheKey, fromStorageResolved.data, fromStorageResolved.contentType, fromStorageResolved.version);
        return {
          data: fromStorageResolved.data,
          contentType: fromStorageResolved.contentType,
          version: fromStorageResolved.version,
        };
      }
    }

    // 3. In-memory cache (no version; treat as fresh for response)
    const cached = this.cache.get(cacheKey);
    if (cached) {
      const age = Date.now() - cached.fetchedAt;
      if (age < this.CACHE_TTL_MS) {
        this.logger.debug(`Cache hit for profile picture: ${jid}`);
        this.touchLru(cacheKey, cached);
        const version = cached.version ?? 0;
        return { data: cached.data, contentType: cached.contentType, version };
      }
      this.cache.delete(cacheKey);
    }

    // 4. Negative cache
    const negativeCached = this.negativeCache.get(cacheKey);
    if (negativeCached) {
      const age = Date.now() - negativeCached.fetchedAt;
      if (age < this.NEGATIVE_CACHE_TTL_MS) {
        this.logger.debug(
          `Profile picture unavailable for ${jid} (account ${accountId}): negative-cache hit (age ${Math.round(age / 1000)}s, resolved=${resolvedJid})`,
        );
        return null;
      }
      this.negativeCache.delete(cacheKey);
    }

    // 5. Fetch from WhatsApp and persist (use resolved JID)
    const fetched = await this.fetchAndStore(accountId, userId, resolvedJid, cacheKey);
    if (fetched) {
      // LID resolution is volatile (in-memory) - also store under the original
      // @lid JID so future lookups by either JID hit storage directly, even
      // after a restart wipes the LID map (mirrors message ingestion).
      if (resolvedJid !== jid) {
        this.saveUnderAlternateJid(accountId, jid, fetched.data, fetched.contentType);
      }
      return {
        data: fetched.data,
        contentType: fetched.contentType,
        version: fetched.version,
      };
    }

    // 6. Last resort: try the CDN URL stored in Message.senderProfilePicUrl
    // This handles cases where on-demand WhatsApp fetch fails (e.g., @lid JIDs)
    // but the CDN URL was captured during message ingestion and may still be valid
    const fromCdn = await this.fetchFromMessageCdnUrl(accountId, jid, cacheKey);
    if (fromCdn) {
      return fromCdn;
    }

    // All stages exhausted - log why so 404s are diagnosable
    this.logger.debug(
      `Profile picture unavailable for ${jid} (account ${accountId}): storage=miss, resolved=${resolvedJid}, whatsapp-fetch=failed, message-cdn-fallback=failed`,
    );
    return null;
  }

  /**
   * Persist profile picture from a CDN URL (e.g. during message ingestion). Fire-and-forget safe.
   * Resolves LID JIDs to real JIDs before storing.
   */
  async saveFromUrl(
    accountId: string,
    jid: string,
    imageUrl: string,
  ): Promise<{ version: number } | null> {
    // Note: During message ingestion, the JID is already resolved by message-ingestion.service
    // before calling saveFromUrl, so we don't need to resolve LID here.
    // The JID passed is the resolved JID (e.g., phone number), not the LID.
    const cacheKey = `${accountId}:${jid}`;
    try {
      const response = await fetch(imageUrl);
      if (!response.ok) return null;
      const arrayBuffer = await response.arrayBuffer();
      const data = Buffer.from(arrayBuffer);
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      const record = await this.profilePictureStorage.save(accountId, jid, data, contentType);
      this.negativeCache.delete(cacheKey);
      this.setMemoryCache(cacheKey, data, contentType, record.version);
      return { version: record.version };
    } catch (error: any) {
      this.logger.debug(`saveFromUrl failed for ${jid}: ${error.message}`);
      return null;
    }
  }

  /**
   * Refresh profile picture from WhatsApp and update persistent storage. Call from scheduler or on-demand.
   * Resolves LID JIDs to real JIDs before fetching.
   */
  async refreshProfilePicture(
    accountId: string,
    userId: string,
    jid: string,
  ): Promise<{ data: Buffer; contentType: string; version: number } | null> {
    // Resolve LID JID to real JID if needed
    const resolvedJid = await this.resolveLidJid(accountId, userId, jid);
    const cacheKey = `${accountId}:${resolvedJid}`;
    const result = await this.fetchAndStore(accountId, userId, resolvedJid, cacheKey);
    if (result) {
      if (resolvedJid !== jid) {
        this.saveUnderAlternateJid(accountId, jid, result.data, result.contentType);
      }
      this.logger.debug(`Refreshed profile picture for ${jid} (account ${accountId}) version ${result.version}`);
    }
    return result;
  }

  /**
   * Persist an already-fetched picture under an alternate JID (e.g. the
   * original @lid when the fetch went through the resolved JID).
   * Fire-and-forget: failures only cost a future fallback path.
   */
  private saveUnderAlternateJid(
    accountId: string,
    jid: string,
    data: Buffer,
    contentType: string,
  ): void {
    const cacheKey = `${accountId}:${jid}`;
    this.profilePictureStorage
      .save(accountId, jid, data, contentType)
      .then((record) => {
        this.negativeCache.delete(cacheKey);
        this.setMemoryCache(cacheKey, data, contentType, record.version);
      })
      .catch((err: any) => {
        this.logger.debug(`Failed to save profile picture under alternate JID ${jid}: ${err.message}`);
      });
  }

  /**
   * Get JIDs that are good candidates for refresh (oldest updated first). For use by scheduler.
   */
  async getRefreshCandidates(limit: number, olderThanHours: number): Promise<{ accountId: string; jid: string }[]> {
    return this.profilePictureStorage.getRefreshCandidatesAllAccounts(limit, olderThanHours);
  }

  /**
   * Get profile picture status (metadata only). Does not fetch from WhatsApp.
   * Resolves LID JIDs to real JIDs before lookup.
   */
  async getProfilePictureStatus(
    accountId: string,
    userId: string,
    jid: string,
    staleThresholdHours: number = 24,
  ): Promise<{
    jid: string;
    hasPicture: boolean;
    version: number;
    updatedAt: string | null;
    isStale: boolean;
  }> {
    // Resolve LID JID to real JID if needed
    const resolvedJid = await this.resolveLidJid(accountId, userId, jid);
    const record = await this.profilePictureStorage.getRecord(accountId, resolvedJid);
    if (!record) {
      return { jid, hasPicture: false, version: 0, updatedAt: null, isStale: false };
    }
    const isStale =
      Date.now() - new Date(record.updatedAt).getTime() > staleThresholdHours * 60 * 60 * 1000;
    return {
      jid,
      hasPicture: true,
      version: record.version,
      updatedAt: new Date(record.updatedAt).toISOString(),
      isStale,
    };
  }

  /**
   * Batch refresh: refresh multiple JIDs. Returns counts of refreshed and failed.
   * Resolves LID JIDs to real JIDs before fetching.
   */
  async refreshStalePictures(
    accountId: string,
    userId: string,
    jids: string[],
  ): Promise<{ refreshed: number; failed: number }> {
    let refreshed = 0;
    let failed = 0;
    for (const jid of jids) {
      try {
        // Resolve LID JID to real JID if needed (refreshProfilePicture handles this)
        const result = await this.refreshProfilePicture(accountId, userId, jid);
        if (result) refreshed++;
        else failed++;
      } catch (e: any) {
        this.logger.warn(`Refresh failed for ${jid}: ${e.message}`);
        failed++;
      }
    }
    return { refreshed, failed };
  }

  private setMemoryCache(
    cacheKey: string,
    data: Buffer,
    contentType: string,
    version?: number,
  ): void {
    this.evictIfNeeded();
    this.cache.set(cacheKey, {
      data,
      contentType,
      fetchedAt: Date.now(),
      version,
    });
  }

  private touchLru(cacheKey: string, entry: CachedProfilePicture): void {
    this.cache.delete(cacheKey);
    this.cache.set(cacheKey, entry);
  }

  private async fetchAndStore(
    accountId: string,
    userId: string,
    jid: string,
    cacheKey: string,
  ): Promise<{ data: Buffer; contentType: string; version: number } | null> {
    // Raw LIDs cannot have profile pictures fetched by Baileys. Avoid even
    // opening a socket for them; just mark as unavailable.
    if (jid.endsWith('@lid')) {
      this.logger.debug(`Profile picture unavailable for LID ${jid} (account ${accountId})`);
      this.storeNegativeCache(cacheKey);
      return null;
    }

    try {
      const socket = await this.whatsappManagerService.getClientForAccount(accountId, userId);
      if (!socket) {
        // Socket not ready (initializing/reconnecting) - don't negative-cache,
        // the picture may be available once the connection is established
        this.logger.debug(`No WhatsApp socket available for account ${accountId}, skipping negative cache`);
        return null;
      }

      const profilePicUrl = await this.whatsappMessageOperations.fetchProfilePictureUrl(jid, socket);
      if (!profilePicUrl) {
        // fetchProfilePictureUrl returns null only for "no picture available" (permanent),
        // transient errors are thrown instead - safe to negative-cache here
        this.storeNegativeCache(cacheKey);
        return null;
      }

      this.logger.debug(`Fetching profile picture from CDN: ${jid}`);
      const response = await fetch(profilePicUrl);
      if (!response.ok) {
        // CDN URLs expire routinely - this says nothing about whether the
        // contact has a picture, so don't negative-cache; let the message
        // CDN URL fallback (and future retries) run.
        this.logger.warn(`Failed to fetch profile picture from CDN for ${jid}: ${response.status}`);
        return null;
      }

      const arrayBuffer = await response.arrayBuffer();
      const data = Buffer.from(arrayBuffer);
      const contentType = response.headers.get('content-type') || 'image/jpeg';

      const record = await this.profilePictureStorage.save(accountId, jid, data, contentType);
      this.negativeCache.delete(cacheKey);
      this.setMemoryCache(cacheKey, data, contentType, record.version);

      return {
        data,
        contentType,
        version: record.version,
      };
    } catch (error: any) {
      const isTransient = this.isTransientError(error);
      if (isTransient) {
        this.logger.debug(`Transient error fetching profile picture for ${jid}: ${error.message} (skipping negative cache)`);
      } else {
        this.logger.warn(`Failed to fetch profile picture for ${jid}: ${error.message}`);
        this.storeNegativeCache(cacheKey);
      }
      return null;
    }
  }

  /**
   * Fallback: find a recent Message with a CDN URL for this sender and try to download it.
   * CDN URLs are captured during message ingestion and may still be valid for recent messages.
   */
  private async fetchFromMessageCdnUrl(
    accountId: string,
    jid: string,
    cacheKey: string,
  ): Promise<{ data: Buffer; contentType: string; version: number } | null> {
    try {
      const recentMessage = await this.prisma.message.findFirst({
        where: {
          accountId,
          senderId: jid,
          senderProfilePicUrl: { not: null },
        },
        orderBy: { timestamp: 'desc' },
        select: { senderProfilePicUrl: true },
      });

      if (!recentMessage?.senderProfilePicUrl) {
        // Also try chatProfilePicUrl for group JIDs
        if (jid.endsWith('@g.us')) {
          const groupMessage = await this.prisma.message.findFirst({
            where: {
              accountId,
              chatId: jid,
              chatProfilePicUrl: { not: null },
            },
            orderBy: { timestamp: 'desc' },
            select: { chatProfilePicUrl: true },
          });
          if (!groupMessage?.chatProfilePicUrl) return null;
          return this.downloadAndStore(accountId, jid, groupMessage.chatProfilePicUrl, cacheKey);
        }
        return null;
      }

      return this.downloadAndStore(accountId, jid, recentMessage.senderProfilePicUrl, cacheKey);
    } catch (error: any) {
      this.logger.debug(`CDN URL fallback failed for ${jid}: ${error.message}`);
      return null;
    }
  }

  private async downloadAndStore(
    accountId: string,
    jid: string,
    cdnUrl: string,
    cacheKey: string,
  ): Promise<{ data: Buffer; contentType: string; version: number } | null> {
    try {
      const response = await fetch(cdnUrl);
      if (!response.ok) return null;
      const arrayBuffer = await response.arrayBuffer();
      const data = Buffer.from(arrayBuffer);
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      if (data.length < 100) return null; // too small, probably not a real image
      const record = await this.profilePictureStorage.save(accountId, jid, data, contentType);
      this.negativeCache.delete(cacheKey);
      this.setMemoryCache(cacheKey, data, contentType, record.version);
      this.logger.debug(`Recovered profile picture for ${jid} from message CDN URL`);
      return { data, contentType, version: record.version };
    } catch {
      return null;
    }
  }

  /** Detect transient connection errors that should NOT be negative-cached */
  private isTransientError(error: any): boolean {
    const msg = error?.message?.toLowerCase() || '';
    return (
      msg.includes('connection closed') ||
      msg.includes('timed out') ||
      msg.includes('not connected') ||
      msg.includes('econnrefused') ||
      msg.includes('econnreset') ||
      msg.includes('enotfound') ||
      msg.includes('socket hang up')
    );
  }

  private storeNegativeCache(cacheKey: string): void {
    if (this.negativeCache.size >= this.MAX_NEGATIVE_CACHE_SIZE) {
      const oldestKey = this.negativeCache.keys().next().value;
      if (oldestKey) this.negativeCache.delete(oldestKey);
    }
    this.negativeCache.set(cacheKey, { fetchedAt: Date.now() });
  }

  private evictIfNeeded(): void {
    if (this.cache.size >= this.MAX_CACHE_SIZE) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) {
        this.cache.delete(oldestKey);
        this.logger.debug(`Evicted oldest cache entry: ${oldestKey}`);
      }
    }
  }

  clearCache(): void {
    this.cache.clear();
    this.negativeCache.clear();
    this.logger.log('Profile picture cache cleared (positive + negative)');
  }

  /**
   * Clear negative cache entry for a specific JID
   */
  clearNegativeCache(accountId: string, jid: string): void {
    const cacheKey = `${accountId}:${jid}`;
    if (this.negativeCache.has(cacheKey)) {
      this.negativeCache.delete(cacheKey);
      this.logger.debug(`Cleared negative cache for ${jid}`);
    }
  }

  getCacheStats(): { size: number; maxSize: number; negativeCacheSize: number } {
    return {
      size: this.cache.size,
      maxSize: this.MAX_CACHE_SIZE,
      negativeCacheSize: this.negativeCache.size,
    };
  }
}
