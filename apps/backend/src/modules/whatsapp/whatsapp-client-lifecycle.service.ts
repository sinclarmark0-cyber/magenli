import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import makeWASocket, {
  WASocket,
  Browsers,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
} from 'baileys';
import { promises as fs } from 'fs';
import * as path from 'path';
import { PrismaService } from '../../database/prisma.service';
import { BaileysAuthStoreService } from './baileys-auth-store.service';
import { resolveAuthDir } from './whatsapp-auth-path';
import { UserClient } from './whatsapp-client.types';

/**
 * Handles WhatsApp client lifecycle: creation, destruction, and session restoration
 * Extracted from WhatsAppManagerService to follow single responsibility principle
 */
@Injectable()
export class WhatsAppClientLifecycleService {
  private readonly logger = new Logger(WhatsAppClientLifecycleService.name);

  constructor(
    private configService: ConfigService,
    private baileysAuthStore: BaileysAuthStoreService,
    private prisma: PrismaService,
  ) {}

  /**
   * Create a new WhatsApp client instance for an account using Baileys
   */
  async createClientForAccount(
    accountId: string,
    userId: string,
    setupEventHandlers: (userClient: UserClient, saveCreds: () => Promise<void>) => void,
  ): Promise<UserClient | null> {
    try {
      this.logger.debug(`Creating Baileys WhatsApp client for account ${accountId} (user ${userId})`);

      // Use file-based auth state (more reliable than DB for initial connection)
      const authDir = resolveAuthDir(this.configService, accountId);
      await fs.mkdir(authDir, { recursive: true });
      const { state: authState, saveCreds } = await useMultiFileAuthState(authDir);
      this.logger.debug(`Using file-based auth state from ${authDir}`);

      // Enforce secure file permissions on auth directory
      await this.enforceAuthDirectoryPermissions(authDir);

      // Fetch the latest WhatsApp Web version for compatibility
      let version: [number, number, number] | undefined;
      try {
        const versionInfo = await fetchLatestBaileysVersion();
        version = versionInfo.version;
        this.logger.log(`Using WhatsApp Web version: ${version.join('.')} (isLatest: ${versionInfo.isLatest})`);
      } catch (error: any) {
        this.logger.warn(`Could not fetch latest WA version, using default: ${error.message}`);
      }

      const userClient: UserClient = {
        accountId,
        userId,
        socket: null,
        isInitialized: false,
        isAuthenticated: false,
        currentQrCode: null,
        botSentMessageIds: new Set(),
        reconnectAttempts: 0,
        lastReconnectAttempt: null,
        isReconnecting: false,
        keepaliveTimer: null,
        lastKeepaliveActivity: null,
        reconnectRetryTimer: null,
      };

      // Create Baileys socket with configuration optimized for stability
      const socket = makeWASocket({
        auth: authState,
        browser: Browsers.ubuntu('Chrome'),
        version,
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        defaultQueryTimeoutMs: 60000,
        connectTimeoutMs: 60000,
        qrTimeout: 60000,
        getMessage: async () => undefined,
        logger: {
          level: 'silent',
          child: () => ({
            level: 'silent',
            child: () => ({} as any),
            trace: () => {},
            debug: () => {},
            info: () => {},
            warn: () => {},
            error: () => {},
          }),
          trace: () => {},
          debug: () => {},
          info: () => {},
          warn: () => {},
          error: () => {},
        },
      });

      userClient.socket = socket;

      // Setup event handlers (delegated to manager)
      setupEventHandlers(userClient, saveCreds);

      userClient.isInitialized = true;
      this.logger.log(`Baileys client initialized for account ${accountId} (user ${userId})`);

      return userClient;
    } catch (error: any) {
      this.logger.error(
        `Failed to create Baileys client for account ${accountId} (user ${userId}): ${error.message}`,
        error.stack,
      );
      return null;
    }
  }

  /**
   * Destroy a single client instance
   */
  async destroyClient(
    accountId: string,
    userClient: UserClient,
    stopKeepalive: (accountId: string) => void,
    cancelReconnectRetryTimer: (accountId: string) => void,
  ): Promise<void> {
    try {
      // Stop all timers
      stopKeepalive(accountId);
      cancelReconnectRetryTimer(accountId);

      // Close socket
      if (userClient.socket) {
        userClient.socket.end(undefined);
        userClient.socket = null;
      }

      this.logger.debug(`Destroyed client for account ${accountId} (user ${userClient.userId})`);
    } catch (error: any) {
      this.logger.warn(`Error destroying client for account ${accountId}: ${error.message}`);
    }
  }

  /**
   * Restore existing WhatsApp sessions on startup
   */
  async restoreExistingSessions(
    getClientForAccount: (accountId: string, userId: string) => Promise<WASocket | null>,
  ): Promise<{ successCount: number; failureCount: number }> {
    this.logger.log('Starting WhatsApp session restoration...');

    try {
      const activeAccounts = await this.prisma.whatsAppAccount.findMany({
        where: { isActive: true },
      });

      if (activeAccounts.length === 0) {
        this.logger.log('No active WhatsApp accounts found to restore');
        return { successCount: 0, failureCount: 0 };
      }

      this.logger.log(`Found ${activeAccounts.length} active account(s) to restore`);

      const restorePromises = activeAccounts.map(async (account) => {
        try {
          const hasAuthFiles = await this.hasValidAuthFiles(account.id);
          if (!hasAuthFiles) {
            this.logger.warn(
              `Auth files missing for account ${account.id} (${account.name}), skipping restore.`,
            );
            return { accountId: account.id, success: false, reason: 'missing_auth_files' };
          }

          await getClientForAccount(account.id, account.userId);
          this.logger.log(`Successfully restored WhatsApp session for account ${account.id} (${account.name})`);
          return { accountId: account.id, success: true };
        } catch (error: any) {
          this.logger.warn(`Failed to restore session for account ${account.id}: ${error.message}`);
          return { accountId: account.id, success: false, reason: error.message };
        }
      });

      const results = await Promise.allSettled(restorePromises);

      let successCount = 0;
      let failureCount = 0;

      results.forEach((result) => {
        if (result.status === 'fulfilled' && result.value.success) {
          successCount++;
        } else {
          failureCount++;
        }
      });

      this.logger.log(
        `WhatsApp session restoration complete: ${successCount} succeeded, ${failureCount} failed`,
      );

      return { successCount, failureCount };
    } catch (error: any) {
      this.logger.error(`Error during session restoration: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Check if valid authentication files exist for an account
   */
  async hasValidAuthFiles(accountId: string): Promise<boolean> {
    const authDir = resolveAuthDir(this.configService, accountId);

    try {
      const stats = await fs.stat(authDir);
      if (!stats.isDirectory()) {
        return false;
      }

      const credsPath = path.join(authDir, 'creds.json');
      await fs.access(credsPath);

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete auth state when user logs out
   */
  async deleteAuthState(accountId: string): Promise<void> {
    await this.baileysAuthStore.deleteAuthState(accountId);
  }

  /**
   * Flush all pending auth saves during shutdown
   */
  async flushAllAuthStates(): Promise<void> {
    await this.baileysAuthStore.flushAll();
  }

  /**
   * Enforce secure file permissions on auth directory
   */
  private async enforceAuthDirectoryPermissions(authDir: string): Promise<void> {
    try {
      await fs.chmod(authDir, 0o700);
      this.logger.debug(`Set directory permissions to 700 for ${authDir}`);

      const entries = await fs.readdir(authDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(authDir, entry.name);

        if (entry.isFile()) {
          await fs.chmod(fullPath, 0o600);
        } else if (entry.isDirectory()) {
          await this.enforceAuthDirectoryPermissions(fullPath);
        }
      }

      this.logger.debug(`Enforced secure permissions on auth directory: ${authDir}`);
    } catch (error: any) {
      this.logger.warn(
        `Failed to enforce permissions on ${authDir}: ${error.message}. ` +
        `This may be a security risk on multi-user systems.`,
      );
    }
  }
}
