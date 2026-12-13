import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';
import { 
  AuthenticationState, 
  AuthenticationCreds,
  SignalDataTypeMap,
  BufferJSON, 
  initAuthCreds,
  proto,
} from 'baileys';
import { promises as fs } from 'fs';
import { resolveAuthDir } from './whatsapp-auth-path';

interface AuthStateCache {
  creds: AuthenticationCreds;
  keys: Record<string, any>;
  lastSave: number;
  lastAccess: number;
  pendingSave: NodeJS.Timeout | null;
}

/**
 * Database-backed authentication state storage for Baileys
 * Stores per-account auth state in WhatsAppSession.sessionData using BufferJSON serialization
 *
 * This implementation closely follows the useMultiFileAuthState pattern from Baileys
 * but stores everything in a single JSON blob in the database.
 *
 * Implements LRU eviction to prevent unbounded memory growth.
 */
@Injectable()
export class BaileysAuthStoreService {
  private readonly logger = new Logger(BaileysAuthStoreService.name);
  private readonly authCache = new Map<string, AuthStateCache>();
  private readonly SAVE_DEBOUNCE_MS = 3000; // 3 second debounce for frequent updates
  private readonly MAX_CACHE_SIZE = 100; // Maximum number of auth states to keep in memory
  private readonly CACHE_EVICTION_AGE_MS = 60 * 60 * 1000; // Evict entries older than 1 hour

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
  ) {}

  /**
   * Load authentication state for an account from database
   * Returns the auth state in the format expected by Baileys makeWASocket
   */
  async loadAuthState(accountId: string): Promise<AuthenticationState> {
    try {
      // Check cache first
      const cached = this.authCache.get(accountId);
      if (cached) {
        this.logger.debug(`Using cached auth state for account ${accountId}`);
        return this.createAuthStateInterface(accountId, cached.creds, cached.keys);
      }

      // Load from database
      const session = await this.prisma.whatsAppSession.findUnique({
        where: { accountId },
      });

      let creds: AuthenticationCreds;
      let keys: Record<string, any> = {};

      if (session && session.sessionData) {
        try {
          // Parse JSON with BufferJSON reviver to restore Buffers
          const parsed = JSON.parse(session.sessionData, BufferJSON.reviver);
          creds = parsed.creds || initAuthCreds();
          keys = parsed.keys || {};
          this.logger.log(`Loaded auth state for account ${accountId} from database`);
        } catch (parseError: any) {
          this.logger.error(
            `Failed to parse auth state for account ${accountId}: ${parseError.message}. Creating fresh credentials.`
          );
          creds = initAuthCreds();
          keys = {};
        }
      } else {
        // No session exists, create fresh credentials
        this.logger.log(`No session found for account ${accountId}, creating fresh credentials`);
        creds = initAuthCreds();
        keys = {};
      }

      // Cache the state
      const now = Date.now();
      this.authCache.set(accountId, {
        creds,
        keys,
        lastSave: now,
        lastAccess: now,
        pendingSave: null,
      });

      // Perform cache eviction if needed
      this.evictCacheIfNeeded();

      return this.createAuthStateInterface(accountId, creds, keys);
    } catch (error: any) {
      this.logger.error(`Error loading auth state for account ${accountId}: ${error.message}`, error.stack);
      // Return fresh credentials on error
      const creds = initAuthCreds();
      const keys = {};
      const now = Date.now();
      this.authCache.set(accountId, {
        creds,
        keys,
        lastSave: now,
        lastAccess: now,
        pendingSave: null,
      });

      // Perform cache eviction if needed
      this.evictCacheIfNeeded();

      return this.createAuthStateInterface(accountId, creds, keys);
    }
  }

  /**
   * Create the AuthenticationState interface expected by Baileys
   * This matches the structure returned by useMultiFileAuthState
   */
  private createAuthStateInterface(
    accountId: string,
    creds: AuthenticationCreds,
    keys: Record<string, any>
  ): AuthenticationState {
    return {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]): Promise<{ [id: string]: SignalDataTypeMap[T] }> => {
          try {
            const cached = this.authCache.get(accountId);
            if (!cached) return {};

            // Update last access time
            cached.lastAccess = Date.now();

            const data: { [id: string]: SignalDataTypeMap[T] } = {};
            for (const id of ids) {
              const key = `${type}-${id}`;
              let value = cached.keys[key];

              // Special handling for app-state-sync-key - needs to be converted to protobuf
              if (type === 'app-state-sync-key' && value) {
                try {
                  value = proto.Message.AppStateSyncKeyData.create(value);
                } catch (protoError: any) {
                  this.logger.error(`Failed to deserialize app-state-sync-key for account ${accountId}: ${protoError.message}`);
                  continue; // Skip this key
                }
              }

              if (value) {
                data[id] = value;
              }
            }
            return data;
          } catch (error: any) {
            this.logger.error(`Error in keys.get for account ${accountId}: ${error.message}`, error.stack);
            return {}; // Return empty object on error to prevent crashes
          }
        },
        set: async (data: any): Promise<void> => {
          try {
            const cached = this.authCache.get(accountId);
            if (!cached) {
              this.logger.warn(`Attempted to set keys for non-cached account ${accountId}`);
              return;
            }

            // Update last access time
            cached.lastAccess = Date.now();

            for (const category in data) {
              for (const id in data[category]) {
                const key = `${category}-${id}`;
                const value = data[category][id];

                if (value === null || value === undefined) {
                  delete cached.keys[key];
                } else {
                  cached.keys[key] = value;
                }
              }
            }

            // Schedule debounced save
            this.scheduleSave(accountId);
          } catch (error: any) {
            this.logger.error(`Error in keys.set for account ${accountId}: ${error.message}`, error.stack);
            // Don't throw - allow Baileys to continue operating
          }
        },
      },
    };
  }

  /**
   * Save credentials when they update (called from creds.update event)
   */
  async saveCreds(accountId: string): Promise<void> {
    const cached = this.authCache.get(accountId);
    if (!cached) {
      this.logger.warn(`No cached state to save for account ${accountId}`);
      return;
    }

    // Schedule debounced save
    this.scheduleSave(accountId);
  }

  /**
   * Update credentials in cache (called when creds change)
   */
  updateCreds(accountId: string, creds: AuthenticationCreds): void {
    const cached = this.authCache.get(accountId);
    if (cached) {
      cached.creds = creds;
      this.scheduleSave(accountId);
    }
  }

  /**
   * Delete authentication state for an account (on logout/disconnect)
   */
  async deleteAuthState(accountId: string): Promise<void> {
    try {
      // Cancel pending save
      const cached = this.authCache.get(accountId);
      if (cached?.pendingSave) {
        clearTimeout(cached.pendingSave);
      }

      // Remove from cache
      this.authCache.delete(accountId);

      // Delete from database
      await this.prisma.whatsAppSession.deleteMany({
        where: { accountId },
      });

      // ALSO delete file-based auth directory if it exists
      const fileAuthDir = resolveAuthDir(this.configService, accountId);

      try {
        await fs.access(fileAuthDir);
        // Directory exists, remove it recursively
        await fs.rm(fileAuthDir, { recursive: true, force: true });
        this.logger.log(`Deleted file-based auth directory for account ${accountId} at ${fileAuthDir}`);
      } catch (error: any) {
        // Directory doesn't exist or couldn't be accessed, that's fine
        if (error.code !== 'ENOENT') {
          this.logger.warn(`Could not delete file-based auth directory for account ${accountId}: ${error.message}`);
        }
      }

      this.logger.log(`Deleted auth state for account ${accountId}`);
    } catch (error: any) {
      this.logger.error(`Error deleting auth state for account ${accountId}: ${error.message}`, error.stack);
    }
  }

  /**
   * Schedule a debounced save operation
   */
  private scheduleSave(accountId: string): void {
    const cached = this.authCache.get(accountId);
    if (!cached) return;

    // Clear existing timer
    if (cached.pendingSave) {
      clearTimeout(cached.pendingSave);
    }

    // Schedule new save
    cached.pendingSave = setTimeout(() => {
      this.performSave(accountId)
        .then(() => {
          cached.lastSave = Date.now();
          cached.pendingSave = null;
        })
        .catch((error) => {
          this.logger.error(`Debounced save failed for account ${accountId}: ${error.message}`);
          cached.pendingSave = null;
        });
    }, this.SAVE_DEBOUNCE_MS);
  }

  /**
   * Perform the actual database save operation
   */
  private async performSave(accountId: string): Promise<void> {
    const cached = this.authCache.get(accountId);
    if (!cached) return;

    try {
      // Serialize state with BufferJSON replacer
      const serialized = JSON.stringify(
        {
          creds: cached.creds,
          keys: cached.keys,
        },
        BufferJSON.replacer
      );

      // Upsert to database
      await this.prisma.whatsAppSession.upsert({
        where: { accountId },
        create: {
          accountId,
          sessionData: serialized,
          isActive: true,
        },
        update: {
          sessionData: serialized,
          isActive: true,
          updatedAt: new Date(),
        },
      });

      this.logger.debug(`Saved auth state for account ${accountId}`);
    } catch (error: any) {
      this.logger.error(`Failed to save auth state for account ${accountId}: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Evict cache entries if cache size exceeds limit
   * Uses LRU (Least Recently Used) eviction strategy
   */
  private async evictCacheIfNeeded(): Promise<void> {
    if (this.authCache.size <= this.MAX_CACHE_SIZE) {
      return;
    }

    const now = Date.now();
    const entriesToEvict: Array<{ accountId: string; lastAccess: number }> = [];

    // Collect all entries with their access times
    for (const [accountId, cached] of this.authCache.entries()) {
      entriesToEvict.push({ accountId, lastAccess: cached.lastAccess });
    }

    // Sort by lastAccess (oldest first)
    entriesToEvict.sort((a, b) => a.lastAccess - b.lastAccess);

    // Calculate how many entries to evict
    const countToEvict = this.authCache.size - this.MAX_CACHE_SIZE + 10; // Extra buffer

    // Evict oldest entries
    const evictedAccountIds: string[] = [];
    for (let i = 0; i < countToEvict && i < entriesToEvict.length; i++) {
      const accountId = entriesToEvict[i].accountId;
      const cached = this.authCache.get(accountId);

      if (!cached) continue;

      // Flush any pending saves before eviction
      if (cached.pendingSave) {
        clearTimeout(cached.pendingSave);
        cached.pendingSave = null;
        try {
          await this.performSave(accountId);
        } catch (error: any) {
          this.logger.error(`Failed to save auth state before eviction for account ${accountId}: ${error.message}`);
        }
      }

      this.authCache.delete(accountId);
      evictedAccountIds.push(accountId);
    }

    if (evictedAccountIds.length > 0) {
      this.logger.log(
        `Auth cache eviction: removed ${evictedAccountIds.length} entries ` +
        `(cache size: ${this.authCache.size}/${this.MAX_CACHE_SIZE})`
      );
    }
  }

  /**
   * Evict stale cache entries (not accessed recently)
   * Should be called periodically to free memory for inactive accounts
   */
  async evictStaleEntries(): Promise<void> {
    const now = Date.now();
    const staleThreshold = now - this.CACHE_EVICTION_AGE_MS;
    const staleAccountIds: string[] = [];

    for (const [accountId, cached] of this.authCache.entries()) {
      if (cached.lastAccess < staleThreshold) {
        // Flush any pending saves before eviction
        if (cached.pendingSave) {
          clearTimeout(cached.pendingSave);
          cached.pendingSave = null;
          try {
            await this.performSave(accountId);
          } catch (error: any) {
            this.logger.error(`Failed to save auth state before stale eviction for account ${accountId}: ${error.message}`);
          }
        }

        this.authCache.delete(accountId);
        staleAccountIds.push(accountId);
      }
    }

    if (staleAccountIds.length > 0) {
      this.logger.log(
        `Auth cache stale eviction: removed ${staleAccountIds.length} entries ` +
        `not accessed in ${this.CACHE_EVICTION_AGE_MS / (60 * 1000)} minutes`
      );
    }
  }

  /**
   * Force save all pending changes (useful on shutdown)
   */
  async flushAll(): Promise<void> {
    const promises: Promise<void>[] = [];

    for (const [accountId, cached] of this.authCache.entries()) {
      if (cached.pendingSave) {
        clearTimeout(cached.pendingSave);
        cached.pendingSave = null;
      }
      promises.push(this.performSave(accountId));
    }

    await Promise.allSettled(promises);
    this.logger.log('Flushed all pending auth state saves');
  }

  /**
   * Get all accounts with active WhatsApp sessions
   * Used for auto-restore on application startup
   */
  async getActiveAccountSessions(): Promise<Array<{ accountId: string; updatedAt: Date }>> {
    try {
      const sessions = await this.prisma.whatsAppSession.findMany({
        where: { isActive: true },
        select: { accountId: true, updatedAt: true },
      });

      this.logger.debug(`Found ${sessions.length} active WhatsApp sessions`);
      return sessions;
    } catch (error: any) {
      this.logger.error(`Error fetching active account sessions: ${error.message}`, error.stack);
      return [];
    }
  }
}
