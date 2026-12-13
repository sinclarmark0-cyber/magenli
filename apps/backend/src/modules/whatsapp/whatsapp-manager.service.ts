import { Injectable, Logger, OnModuleDestroy, OnModuleInit, forwardRef } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WASocket, DisconnectReason, WAMessageStubType, proto } from 'baileys';
import { Boom } from '@hapi/boom';
import { EventEmitter } from 'events';
import { UserClient, WHATSAPP_CONSTANTS, CachedContact } from './whatsapp-client.types';
import { WhatsAppClientLifecycleService } from './whatsapp-client-lifecycle.service';
import { WhatsAppConnectionManagerService } from './whatsapp-connection-manager.service';
import { WhatsAppMessageOperationsService } from './whatsapp-message-operations.service';
import { GroupCacheService } from './group-cache.service';
import { ContactCacheService } from './contact-cache.service';
import { ChannelCacheService } from './channel-cache.service';
import { ProfilePictureService } from './profile-picture.service';
import { PrismaService } from '../../database/prisma.service';

/**
 * Orchestrates WhatsApp client management across multiple accounts
 * Delegates to specialized services for specific responsibilities:
 * - WhatsAppClientLifecycleService: Client creation, destruction, session restoration
 * - WhatsAppConnectionManagerService: Reconnection, keepalive, disconnect handling
 * - WhatsAppMessageOperationsService: Message send, delete, forward, media
 */
@Injectable()
export class WhatsAppManagerService extends EventEmitter implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsAppManagerService.name);
  private readonly accountClients: Map<string, UserClient> = new Map();
  private readonly initializingClients: Map<string, Promise<UserClient | null>> = new Map();
  // accountId → when we last emitted a QR for it. Lives on the manager (not
  // UserClient) because the 515 restartRequired right after pairing recreates
  // the client object, wiping any per-client pairing marker.
  private readonly qrPairingStartedAt = new Map<string, number>();

  constructor(
    private configService: ConfigService,
    private clientLifecycle: WhatsAppClientLifecycleService,
    private connectionManager: WhatsAppConnectionManagerService,
    private messageOperations: WhatsAppMessageOperationsService,
    private groupCache: GroupCacheService,
    private contactCache: ContactCacheService,
    private channelCache: ChannelCacheService,
    @Inject(forwardRef(() => ProfilePictureService))
    private profilePictureService: ProfilePictureService,
    private prisma: PrismaService,
  ) {
    super();
  }

  async onModuleInit() {
    this.logger.log('WhatsAppManagerService initializing...');

    const autoRestore = this.configService.get<string>('WHATSAPP_AUTO_RESTORE') !== 'false';
    if (!autoRestore) {
      this.logger.log('WhatsApp auto-restore is disabled via WHATSAPP_AUTO_RESTORE=false');
      return;
    }

    const delayMs = parseInt(this.configService.get<string>('WHATSAPP_RESTORE_DELAY_MS') || '2000', 10);
    await new Promise((resolve) => setTimeout(resolve, delayMs));

    try {
      await this.clientLifecycle.restoreExistingSessions(
        (accountId, userId) => this.getClientForAccount(accountId, userId),
      );
    } catch (error: any) {
      this.logger.error(`Failed to restore WhatsApp sessions: ${error.message}`, error.stack);
    }
  }

  async onModuleDestroy() {
    this.logger.debug('WhatsAppManagerService onModuleDestroy called - starting cleanup...');

    try {
      await this.clientLifecycle.flushAllAuthStates();

      const destroyTimeout = 10000;
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('WhatsApp clients destruction timed out')), destroyTimeout);
      });

      await Promise.race([this.destroyAllClients(), timeoutPromise]);
      this.logger.debug('WhatsAppManagerService destroyed successfully');
    } catch (error: any) {
      this.logger.error(`Error during WhatsAppManagerService destruction: ${error.message}`, error.stack);
    }
  }

  private async destroyAllClients(): Promise<void> {
    const promises: Promise<void>[] = [];

    for (const [accountId, userClient] of Array.from(this.accountClients.entries())) {
      promises.push(
        this.clientLifecycle.destroyClient(
          accountId,
          userClient,
          (id) => this.connectionManager.stopKeepalive(id, this.accountClients.get(id)),
          (id) => this.connectionManager.cancelReconnectRetryTimer(id, this.accountClients.get(id)),
        ),
      );
    }

    await Promise.allSettled(promises);
    this.accountClients.clear();
  }

  /**
   * Get or create a WhatsApp client for an account
   */
  async getClientForAccount(accountId: string, userId: string): Promise<WASocket | null> {
    let userClient = this.accountClients.get(accountId);

    if (!userClient) {
      let initPromise = this.initializingClients.get(accountId);

      if (!initPromise) {
        initPromise = this.clientLifecycle.createClientForAccount(
          accountId,
          userId,
          (client, saveCreds) => this.setupEventHandlers(client, saveCreds),
        );
        this.initializingClients.set(accountId, initPromise);

        try {
          userClient = await initPromise;
          if (userClient) {
            this.accountClients.set(accountId, userClient);
          }
        } finally {
          this.initializingClients.delete(accountId);
        }
      } else {
        userClient = await initPromise;
      }

      if (!userClient) {
        return null;
      }
    } else {
      if (userClient.reconnectAttempts >= WHATSAPP_CONSTANTS.MAX_RECONNECT_ATTEMPTS) {
        this.logger.log(`Resetting reconnect attempts for account ${accountId} due to manual initialization`);
        this.connectionManager.resetReconnectAttempts(userClient);
      }
    }

    return userClient.socket;
  }

  /** Align JID with message ingestion composite id (`remoteJid:msgId`). */
  private normalizeJidForStoredMessageId(jid: string): string {
    const t = jid?.trim?.() ?? jid;
    if (typeof t === 'string' && t.endsWith('@c.us')) {
      return t.replace('@c.us', '@s.whatsapp.net');
    }
    return t;
  }

  /**
   * Setup Baileys event handlers for a client
   */
  private setupEventHandlers(userClient: UserClient, saveCreds: () => Promise<void>): void {
    const { accountId, userId, socket } = userClient;
    if (!socket) return;

    socket.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr, isNewLogin } = update;

      if (qr) {
        userClient.currentQrCode = qr;
        this.qrPairingStartedAt.set(accountId, Date.now());
        this.logger.log(`QR code received for account ${accountId} (user ${userId})`);
        this.emit('qr', { accountId, userId, qr });
      }

      if (connection === 'close') {
        userClient.isAuthenticated = false;
        userClient.currentQrCode = null;

        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
        const reason = DisconnectReason[statusCode] || `Unknown (${statusCode})`;

        this.logger.warn(
          `WhatsApp client disconnected for account ${accountId} (user ${userId}). Reason: ${reason} (code: ${statusCode})`,
        );
        this.connectionManager.stopKeepalive(accountId, userClient);
        this.emit('disconnected', { accountId, userId, reason });

        if (statusCode === DisconnectReason.loggedOut) {
          this.logger.log(`Account ${accountId} (user ${userId}) logged out. Will need to reinitialize.`);
          userClient.reconnectAttempts = 0;
          this.removeClient(accountId);
          await this.clientLifecycle.deleteAuthState(accountId);
          return;
        }

        if (statusCode === 405) {
          this.logger.error(
            `Account ${accountId} (user ${userId}) got 405 error during registration. ` +
            `WhatsApp is rejecting the connection. Please wait at least 5 minutes before trying again.`,
          );
          userClient.isReconnecting = false;
          userClient.isAuthenticated = false;
          userClient.currentQrCode = null;
          this.emit('registration_blocked', {
            accountId,
            userId,
            reason: 'WhatsApp rejected registration (405). Please wait 5 minutes and try again.',
          });
          return;
        }

        this.logger.warn(`Disconnected account ${accountId} (user ${userId}) (${reason}), attempting reconnection...`);
        this.connectionManager
          .attemptReconnection(
            accountId,
            userId,
            reason,
            userClient,
            (id, uid) => this.getClientForAccount(id, uid),
            this.accountClients,
            this,
          )
          .catch((error) => {
            this.connectionManager.handleReconnectionError(accountId, userId, error, 'DISCONNECT_EVENT', this);
          });
      }

      if (connection === 'open') {
        userClient.isAuthenticated = true;
        userClient.currentQrCode = null;
        userClient.reconnectAttempts = 0;
        userClient.isReconnecting = false;

        this.logger.log(`WhatsApp client authenticated for account ${accountId} (user ${userId})`);
        this.emit('ready', { accountId, userId });

        // Baileys' isNewLogin is easy to lose: WhatsApp often sends a 515
        // restartRequired right after QR pairing, and the forced reconnect
        // builds a brand-new client whose connection.open carries
        // isNewLogin=false. A QR emitted shortly before the open is the
        // reliable pairing signal — established accounts reconnecting with
        // stored creds never see a QR.
        const qrPairingAt = this.qrPairingStartedAt.get(accountId);
        this.qrPairingStartedAt.delete(accountId);
        const pairedViaQr =
          qrPairingAt !== undefined &&
          Date.now() - qrPairingAt < WHATSAPP_CONSTANTS.QR_PAIRING_WINDOW_MS;

        if (isNewLogin || pairedViaQr) {
          this.logger.log(
            `First-time login detected for account ${accountId} (user ${userId})` +
              (isNewLogin ? '' : ' (via QR pairing, isNewLogin was lost)'),
          );
          this.emit('new-login', { accountId, userId });
        }

        this.connectionManager.startKeepalive(accountId, userClient);

        // Keep linked-device presence as 'unavailable' so WhatsApp Mobile keeps
        // pushing notifications to the user's phone. markOnlineOnConnect:false
        // alone is not enough — Baileys docs require sending 'unavailable' on
        // connect and then periodically (handled by the keepalive).
        socket
          .sendPresenceUpdate('unavailable')
          .catch((err) =>
            this.logger.warn(
              `Initial presence 'unavailable' failed for account ${accountId}: ${err?.message ?? err}`,
            ),
          );

        // Extract phone number from socket, then fetch profile picture (fire-and-forget)
        this.saveAccountPhoneNumber(accountId, socket)
          .then(() => this.fetchAccountProfilePicture(accountId, userId, userClient))
          .catch(() => {});
      }
    });

    socket.ev.on('creds.update', saveCreds);

    socket.ev.on('messages.upsert', async (event) => {
      try {
        for (const msg of event.messages) {
          if (msg.key.remoteJid === 'status@broadcast') {
            continue;
          }

          const adapterMessage = await this.messageOperations.convertToAdapterMessage(
            accountId,
            userId,
            msg,
            socket,
          );

          this.logger.debug(`Message received for account ${accountId} (user ${userId}) from ${msg.key.remoteJid}`);
          this.emit('message', { accountId, userId, message: adapterMessage });
        }
      } catch (error: any) {
        this.logger.error(
          `Error in messages.upsert event handler for account ${accountId} (user ${userId}): ${error.message}`,
          error.stack,
        );
      }
    });

    // Delete-for-everyone / revoke: Baileys emits messages.update with messageStubType REVOKE (see process-message.js)
    socket.ev.on('messages.update', (updates) => {
      try {
        for (const item of updates) {
          const u = item.update;
          const isRevoke =
            u?.messageStubType === WAMessageStubType.REVOKE ||
            u?.message?.protocolMessage?.type === proto.Message.ProtocolMessage.Type.REVOKE;
          if (!isRevoke) {
            continue;
          }

          const key = item.key;
          const remoteJid = key?.remoteJid;
          const messageId = key?.id;
          if (!remoteJid || remoteJid === 'status@broadcast' || !messageId) {
            continue;
          }

          const normalized = this.normalizeJidForStoredMessageId(remoteJid);
          const normalizedAlt = key.remoteJidAlt ? this.normalizeJidForStoredMessageId(key.remoteJidAlt) : null;
          const whatsappMessageId = `${normalized}:${messageId}`;
          const whatsappMessageIdAlt =
            normalizedAlt && normalizedAlt !== normalized ? `${normalizedAlt}:${messageId}` : undefined;

          this.logger.debug(
            `WhatsApp revoke for account ${accountId}: ${whatsappMessageId}${whatsappMessageIdAlt ? ` (alt ${whatsappMessageIdAlt})` : ''}`,
          );
          this.emit('whatsapp-revoke', { accountId, userId, whatsappMessageId, whatsappMessageIdAlt });
        }
      } catch (error: any) {
        this.logger.error(
          `Error in messages.update (revoke) handler for account ${accountId} (user ${userId}): ${error.message}`,
          error.stack,
        );
      }
    });

    // Handle history sync (delivers historical messages after first-time QR scan)
    socket.ev.on('messaging-history.set', ({ messages: newMessages, chats, contacts, lidPnMappings, syncType }) => {
      try {
        this.logger.debug(`messaging-history.set for account ${accountId}: ${chats?.length || 0} chats, ${newMessages?.length || 0} messages, syncType: ${syncType}`);
        
        if (chats && chats.length > 0) {
          // Log all chats to debug channel detection
          const allChatIds = chats.map((c) => ({ id: c.id, name: c.name, hasNewsletter: c.id?.includes('newsletter') }));
          this.logger.debug(`History sync chats for account ${accountId}: ${JSON.stringify(allChatIds.slice(0, 20))}`);
          
          const channelsToCache = chats
            .filter((c) => c.id?.endsWith('@newsletter') && c.name)
            .map((c) => ({ jid: c.id, name: c.name! }));

          if (channelsToCache.length > 0) {
            channelsToCache.forEach(channel => {
              this.channelCache.setChannelName(accountId, channel.jid, channel.name).catch(() => {});
            });
            this.logger.debug(`Pre-cached ${channelsToCache.length} channels from history sync for account ${accountId}`);
          } else {
            this.logger.debug(`No channels found in history sync for account ${accountId} (checked ${chats.length} chats)`);
          }
        }

        if (contacts && contacts.length > 0) {
          const contactsToCache = contacts
            .map((c) => {
              const lid = c.lid;
              const realJid = (c as any).phoneNumber
                ? ((c as any).phoneNumber.includes('@') ? (c as any).phoneNumber : `${(c as any).phoneNumber}@s.whatsapp.net`)
                : (c.id?.endsWith('@s.whatsapp.net') ? c.id : undefined);
              const entries: Array<{ contactJid: string; realJid?: string; name?: string; notify?: string }> = [];
              if (lid) entries.push({ contactJid: lid, realJid, name: c.name, notify: c.notify });
              if (realJid) entries.push({ contactJid: realJid, realJid, name: c.name, notify: c.notify });
              if (c.id && c.id !== realJid) entries.push({ contactJid: c.id, realJid, name: c.name, notify: c.notify });
              return entries;
            })
            .flat();

          if (contactsToCache.length > 0) {
            this.contactCache.bulkSetContacts(accountId, contactsToCache).catch(() => {});
            this.logger.debug(`Cached ${contactsToCache.length} contacts from messaging-history.set for account ${accountId}`);
          }
        }

        if (lidPnMappings && Object.keys(lidPnMappings).length > 0) {
          const mappings = Object.entries(lidPnMappings).map(([lid, pn]) => {
            const pnString = String(pn);
            const realJid = pnString.includes('@') ? pnString : `${pnString}@s.whatsapp.net`;
            return { lid, realJid };
          });
          Promise.all(
            mappings.map((m) => this.contactCache.updateLidMapping(accountId, m.lid, m.realJid).catch(() => {})),
          ).then(() => {
            this.logger.debug(`Cached ${mappings.length} LID mappings from messaging-history.set for account ${accountId}`);
          });
        }

        if (newMessages && newMessages.length > 0) {
          this.logger.log(
            `History sync received for account ${accountId}: ${newMessages.length} messages (syncType: ${syncType})`,
          );
          this.emit('history-sync', { accountId, userId, messages: newMessages, syncType });
        }
      } catch (error: any) {
        this.logger.error(
          `Error in messaging-history.set handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });

    // Handle group metadata updates (name changes, etc.)
    socket.ev.on('groups.update', async (updates) => {
      try {
        for (const update of updates) {
          if (update.id && update.subject) {
            await this.groupCache.setGroupName(accountId, update.id, update.subject);
            this.logger.debug(`Updated cached group name for ${update.id}: "${update.subject}"`);
          }
        }
      } catch (error: any) {
        this.logger.error(
          `Error in groups.update event handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });

    // Handle group info received (useful on connection to pre-cache groups)
    socket.ev.on('groups.upsert', async (groups) => {
      try {
        const groupsToCache = groups
          .filter((g) => g.id && g.subject)
          .map((g) => ({ jid: g.id, name: g.subject }));

        if (groupsToCache.length > 0) {
          await this.groupCache.bulkSetGroupNames(accountId, groupsToCache);
          this.logger.debug(`Pre-cached ${groupsToCache.length} group names for account ${accountId}`);
        }
      } catch (error: any) {
        this.logger.error(
          `Error in groups.upsert event handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });

    // Handle chat updates (for channels)
    socket.ev.on('chats.upsert', async (chats) => {
      try {
        this.logger.debug(`chats.upsert for account ${accountId}: ${chats.length} chats`);
        // Log first few chat details for debugging
        const chatDetails = chats.slice(0, 10).map((c) => ({ id: c.id, name: c.name }));
        this.logger.debug(`chats.upsert details: ${JSON.stringify(chatDetails)}`);
        
        const channelsToCache = chats
          .filter((c) => c.id?.endsWith('@newsletter') && c.name)
          .map((c) => ({ jid: c.id, name: c.name! }));

        if (channelsToCache.length > 0) {
          channelsToCache.forEach(channel => {
            this.channelCache.setChannelName(accountId, channel.jid, channel.name).catch(() => {});
          });
          this.logger.debug(`Pre-cached ${channelsToCache.length} channels for account ${accountId}`);
        }
      } catch (error: any) {
        this.logger.error(
          `Error in chats.upsert event handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });

    socket.ev.on('chats.update', async (updates) => {
      try {
        for (const update of updates) {
          if (update.id?.endsWith('@newsletter') && update.name) {
            await this.channelCache.setChannelName(accountId, update.id, update.name);
            this.logger.debug(`Updated cached channel name for ${update.id}: "${update.name}"`);
          }
        }
      } catch (error: any) {
        this.logger.error(
          `Error in chats.update event handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });

    socket.ev.on('chats.delete', async (jids) => {
      try {
        for (const jid of jids) {
          if (jid.endsWith('@newsletter')) {
            await this.channelCache.removeChannel(accountId, jid);
          }
        }
      } catch (error: any) {
        this.logger.error(
          `Error in chats.delete event handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });

    // Handle contacts received — cache contact name mappings
    // Caches both LID (Linked ID) anonymous identifiers and regular phone number JIDs
    socket.ev.on('contacts.upsert', (contacts) => {
      try {
        const contactsToCache: Array<{ contactJid: string; realJid?: string; name?: string; notify?: string }> = [];

        for (const contact of contacts) {
          const lid = contact.lid;
          const realJid = (contact as any).phoneNumber
            ? ((contact as any).phoneNumber.includes('@') ? (contact as any).phoneNumber : `${(contact as any).phoneNumber}@s.whatsapp.net`)
            : (contact.id?.endsWith('@s.whatsapp.net') ? contact.id : undefined);
          const name = contact.name;
          const notify = contact.notify;

          if (lid) {
            contactsToCache.push({ contactJid: lid, realJid, name, notify });
          }

          if (realJid) {
            contactsToCache.push({ contactJid: realJid, realJid, name, notify });
          }

          if (contact.id && contact.id !== realJid) {
            contactsToCache.push({ contactJid: contact.id, realJid, name, notify });
          }
        }

        if (contactsToCache.length > 0) {
          this.contactCache.bulkSetContacts(accountId, contactsToCache).catch(() => {});
          this.logger.debug(`Cached ${contactsToCache.length} contact mappings for account ${accountId}`);
        }
      } catch (error: any) {
        this.logger.error(
          `Error in contacts.upsert handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });

    // Handle LID-to-phone-number mapping updates (Baileys v7)
    socket.ev.on('lid-mapping.update', (mapping: any) => {
      try {
        if (mapping.lid && mapping.pn) {
          const realJid = mapping.pn.includes('@') ? mapping.pn : `${mapping.pn}@s.whatsapp.net`;
          this.contactCache.updateLidMapping(accountId, mapping.lid, realJid).catch(() => {});
          this.logger.debug(`LID mapping updated for account ${accountId}: ${mapping.lid} -> ${realJid}`);
        }
      } catch (error: any) {
        this.logger.error(
          `Error in lid-mapping.update handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });

    // Handle contact updates (name changes, etc.)
    socket.ev.on('contacts.update', (updates) => {
      try {
        for (const update of updates) {
          if (!update.id) continue;
          this.contactCache.updateContactInfo(accountId, update.id, {
            name: update.name,
            notify: update.notify,
          }).catch(() => {});
        }
      } catch (error: any) {
        this.logger.error(
          `Error in contacts.update handler for account ${accountId}: ${error.message}`,
          error.stack,
        );
      }
    });
  }

  // ========== Public API (delegates to services) ==========

  isAccountClientReady(accountId: string): boolean {
    const userClient = this.accountClients.get(accountId);
    return !!(userClient?.isInitialized && userClient?.isAuthenticated);
  }

  getAccountQrCode(accountId: string): string | null {
    return this.accountClients.get(accountId)?.currentQrCode || null;
  }

  hasClient(accountId: string): boolean {
    return this.accountClients.has(accountId);
  }

  resetReconnectAttempts(accountId: string): void {
    const userClient = this.accountClients.get(accountId);
    if (userClient) {
      this.connectionManager.resetReconnectAttempts(userClient);
    }
  }

  isBotSentMessage(accountId: string, messageId: string): boolean {
    return this.messageOperations.isBotSentMessage(this.accountClients.get(accountId), messageId);
  }

  /**
   * Get the UserClient instance for an account
   * Used to access the Baileys store for contact resolution
   */
  getAccountClient(accountId: string): UserClient | undefined {
    return this.accountClients.get(accountId);
  }

  /**
   * Check if a JID is a WhatsApp LID (Linked ID) — an anonymous identifier
   * used instead of phone numbers in privacy-conscious contexts.
   */
  isLidJid(jid: string): boolean {
    return !!jid && jid.endsWith('@lid');
  }

  /**
   * Resolve a LID or JID to contact info (phone number, name, etc.)
   * Delegates to the persistent ContactCacheService.
   * Returns undefined if the LID cannot be resolved.
   */
  resolveContact(accountId: string, lidOrJid: string): CachedContact | undefined {
    return this.contactCache.resolveContact(accountId, lidOrJid);
  }

  /**
   * Resolve a LID JID to its phone-number JID.
   * Fast path: the persistent contact cache. Fallback: Baileys' own
   * signalRepository.lidMapping store (populated from ordinary message
   * traffic without emitting events, so the contact cache can miss while
   * Baileys already knows the mapping). On a fallback hit the mapping is
   * backfilled into the contact cache so future lookups are fast.
   * Returns null when the LID cannot be resolved (e.g. no connected socket).
   */
  async resolveLidToPn(accountId: string, userId: string, lidJid: string): Promise<string | null> {
    if (!this.isLidJid(lidJid)) {
      return null;
    }

    const cached = this.contactCache.resolveContact(accountId, lidJid);
    if (cached?.jid) {
      return cached.jid;
    }

    const socket = this.accountClients.get(accountId)?.socket;
    if (!socket) {
      this.logger.debug(`Cannot resolve LID ${lidJid}: no connected socket for account ${accountId}`);
      return null;
    }

    try {
      const rawPnJid = await (socket as any).signalRepository?.lidMapping?.getPNForLID(lidJid);
      if (!rawPnJid) {
        this.logger.debug(`LID ${lidJid} not found in Baileys lidMapping store (account ${accountId})`);
        return null;
      }

      // getPNForLID returns device-qualified JIDs (e.g. "9725...:0@s.whatsapp.net");
      // strip the device part so storage keys and sender IDs stay canonical
      const pnJid = rawPnJid.replace(/:\d+(?=@)/, '');

      this.logger.debug(`Resolved LID ${lidJid} to ${pnJid} via Baileys lidMapping (account ${accountId})`);
      // Backfill the contact cache so future lookups (names, avatars, storage keys) hit fast path
      this.contactCache
        .updateLidMapping(accountId, lidJid, pnJid)
        .catch((err: any) =>
          this.logger.debug(`Failed to backfill LID mapping ${lidJid} -> ${pnJid}: ${err.message}`),
        );
      return pnJid;
    } catch (error: any) {
      this.logger.debug(`Failed to resolve LID ${lidJid} via lidMapping: ${error.message}`);
      return null;
    }
  }

  /**
   * Get chat or contact name for a given chat ID
   * For groups, uses cached name or fetches from groupMetadata
   * For individual chats, returns null (caller should use message.pushName)
   */
  async getChatName(accountId: string, chatId: string): Promise<string | null> {
    // For newsletters/channels, try cache first then fetch metadata
    if (chatId.endsWith('@newsletter')) {
      // Check cache first (fast path)
      const cachedName = this.channelCache.getChannelName(accountId, chatId);
      if (cachedName && cachedName !== 'Unknown Chat') {
        return cachedName;
      }

      // Cache miss or placeholder - try to fetch from Baileys
      const userClient = this.accountClients.get(accountId);
      if (!userClient?.socket) {
        return cachedName || null;
      }

      try {
        // Fetch newsletter metadata using the JID
        const metadata = await userClient.socket.newsletterMetadata('jid', chatId);
        // Name is nested in thread_metadata.name.text (actual response differs from TS types)
        const threadMeta = (metadata as any)?.thread_metadata;
        const channelName = threadMeta?.name?.text || (metadata as any)?.name || null;

        // Cache the result for future use
        if (channelName) {
          await this.channelCache.setChannelName(accountId, chatId, channelName);
          this.logger.debug(`Fetched channel name for ${chatId}: "${channelName}"`);
        }

        return channelName;
      } catch (error: any) {
        this.logger.warn(`Failed to get newsletter metadata for ${chatId}: ${error.message}`);
        return cachedName || null;
      }
    }

    // For groups, try cache first
    if (chatId.endsWith('@g.us')) {
      // Check cache first (fast path)
      const cachedName = this.groupCache.getGroupName(accountId, chatId);
      if (cachedName) {
        // If cache is stale, refresh in background (but still return cached value)
        if (this.groupCache.isStale(accountId, chatId)) {
          this.refreshGroupNameInBackground(accountId, chatId);
        }
        return cachedName;
      }

      // Cache miss - try to fetch from Baileys
      const userClient = this.accountClients.get(accountId);
      if (!userClient?.socket) {
        return null;
      }

      try {
        const metadata = await userClient.socket.groupMetadata(chatId);
        const groupName = metadata.subject || null;

        // Cache the result for future use
        if (groupName) {
          await this.groupCache.setGroupName(accountId, chatId, groupName);
        }

        return groupName;
      } catch (error) {
        this.logger.warn(`Failed to get group metadata for ${chatId}: ${error.message}`);
        return null;
      }
    }

    // For individual chats, we rely on message.pushName (caller handles this)
    return null;
  }

  /**
   * Refresh group name in background (non-blocking)
   */
  private refreshGroupNameInBackground(accountId: string, chatId: string): void {
    const userClient = this.accountClients.get(accountId);
    if (!userClient?.socket) {
      return;
    }

    // Fire and forget - don't await
    userClient.socket
      .groupMetadata(chatId)
      .then((metadata) => {
        if (metadata.subject) {
          this.groupCache.setGroupName(accountId, chatId, metadata.subject);
          this.logger.debug(`Refreshed stale group name for ${chatId}: "${metadata.subject}"`);
        }
      })
      .catch((error) => {
        this.logger.debug(`Background refresh failed for ${chatId}: ${error.message}`);
      });
  }

  /**
   * Update cached group name (called from event handlers)
   */
  async updateGroupName(accountId: string, groupJid: string, groupName: string): Promise<void> {
    await this.groupCache.setGroupName(accountId, groupJid, groupName);
  }

  /**
   * Get the group cache service (for event handlers to use)
   */
  getGroupCacheService(): GroupCacheService {
    return this.groupCache;
  }

  async sendMessage(accountId: string, chatId: string, content: string) {
    const userClient = this.accountClients.get(accountId);

    if (!userClient || !this.isAccountClientReady(accountId) || !userClient.socket) {
      if (userClient && !userClient.isAuthenticated && !userClient.isReconnecting) {
        this.logger.warn(`Client for account ${accountId} is not authenticated. Attempting reconnection...`);
        await this.connectionManager.attemptReconnection(
          accountId,
          userClient.userId,
          'CLIENT_NOT_READY',
          userClient,
          (id, uid) => this.getClientForAccount(id, uid),
          this.accountClients,
          this,
        );
      }
      throw new Error('WhatsApp client is not ready for this user. Please wait for reconnection or reinitialize.');
    }

    try {
      return await this.messageOperations.sendMessage(
        accountId,
        chatId,
        content,
        userClient,
        (messageId) => this.messageOperations.trackBotSentMessage(userClient, messageId),
      );
    } catch (error: any) {
      if (this.messageOperations.isDisconnectionError(error)) {
        userClient.isAuthenticated = false;
        await this.connectionManager.attemptReconnection(
          accountId,
          userClient.userId,
          'SEND_MESSAGE_ERROR',
          userClient,
          (id, uid) => this.getClientForAccount(id, uid),
          this.accountClients,
          this,
        );
      }
      throw error;
    }
  }

  async sendMedia(
    accountId: string,
    chatId: string,
    media: Buffer,
    mimetype: string,
    caption?: string,
    filename?: string,
  ) {
    const userClient = this.accountClients.get(accountId);

    if (!userClient || !this.isAccountClientReady(accountId) || !userClient.socket) {
      throw new Error('WhatsApp client is not ready for this user.');
    }

    return await this.messageOperations.sendMedia(
      accountId,
      chatId,
      media,
      mimetype,
      caption,
      filename,
      userClient,
      (messageId) => this.messageOperations.trackBotSentMessage(userClient, messageId),
    );
  }

  async deleteMessage(accountId: string, messageId: string) {
    const userClient = this.accountClients.get(accountId);

    if (!userClient || !this.isAccountClientReady(accountId)) {
      if (userClient && !userClient.isAuthenticated && !userClient.isReconnecting) {
        this.logger.warn(`Client for account ${accountId} is not authenticated. Attempting reconnection...`);
        await this.connectionManager
          .attemptReconnection(
            accountId,
            userClient.userId,
            'CLIENT_NOT_READY',
            userClient,
            (id, uid) => this.getClientForAccount(id, uid),
            this.accountClients,
            this,
          )
          .catch((error) => {
            this.connectionManager.handleReconnectionError(accountId, userClient.userId, error, 'CLIENT_NOT_READY', this);
          });
      }
      throw new Error('WhatsApp client is not ready for this user. Please wait for reconnection or reinitialize.');
    }

    this.logger.warn(
      `deleteMessage called with messageId ${messageId} for account ${accountId}. ` +
      `Note: Baileys requires chatId and timestamp for delete-for-me operations.`,
    );
    throw new Error('deleteMessage requires additional context. Use deleteMessageWithContext instead.');
  }

  async deleteMessageWithContext(
    accountId: string,
    chatId: string,
    messageId: string,
    timestamp: number,
    fromMe: boolean,
  ) {
    const userClient = this.accountClients.get(accountId);

    if (!userClient || !this.isAccountClientReady(accountId) || !userClient.socket) {
      throw new Error('WhatsApp client is not ready for this user.');
    }

    try {
      return await this.messageOperations.deleteMessageWithContext(
        accountId,
        chatId,
        messageId,
        timestamp,
        fromMe,
        userClient,
      );
    } catch (error: any) {
      if (this.messageOperations.isDisconnectionError(error)) {
        userClient.isAuthenticated = false;
        await this.connectionManager.attemptReconnection(
          accountId,
          userClient.userId,
          'DELETE_MESSAGE_ERROR',
          userClient,
          (id, uid) => this.getClientForAccount(id, uid),
          this.accountClients,
          this,
        );
      }
      throw error;
    }
  }

  async forwardMessage(accountId: string, messageId: string, toChatId: string) {
    const userClient = this.accountClients.get(accountId);

    if (!userClient || !this.isAccountClientReady(accountId) || !userClient.socket) {
      throw new Error('WhatsApp client is not ready for this user.');
    }

    this.logger.warn(
      `forwardMessage called for account ${accountId}. ` +
      `Note: Baileys requires the original message content for forwarding.`,
    );
    throw new Error('forwardMessage requires the original message content. Use sendMedia instead.');
  }

  async unfollowChannel(accountId: string, jid: string) {
    const userClient = this.accountClients.get(accountId);

    if (!userClient || !this.isAccountClientReady(accountId) || !userClient.socket) {
      throw new Error('WhatsApp client is not ready for this user.');
    }

    try {
      this.logger.log(`Unfollowing channel ${jid} for account ${accountId}`);
      await userClient.socket.newsletterUnfollow(jid);
      await this.channelCache.removeChannel(accountId, jid);
      return { success: true, message: 'Unfollowed channel successfully' };
    } catch (error: any) {
      this.logger.error(`Error unfollowing channel ${jid} for account ${accountId}: ${error.message}`);
      
      // Provide user-friendly error messages
      if (error.message?.includes('Not Allowed')) {
        throw new Error('Cannot unfollow this channel. You may be the owner or it may not allow unfollowing.');
      }
      if (error.message?.includes('unexpected response structure')) {
        // WhatsApp API issue - the unfollow may have actually worked
        // Try to mute instead as a workaround, then remove from cache
        this.logger.warn(`Unfollow returned unexpected response for ${jid}, attempting mute as workaround...`);
        try {
          await userClient.socket.newsletterMute(jid);
          await this.channelCache.removeChannel(accountId, jid);
          return { success: true, message: 'Channel muted and hidden (WhatsApp unfollow API issue)' };
        } catch (muteError: any) {
          this.logger.warn(`Mute also failed for ${jid}: ${muteError.message}`);
          // Just remove from local cache as last resort
          await this.channelCache.removeChannel(accountId, jid);
          return { success: true, message: 'Channel hidden from list (please unfollow manually in WhatsApp)' };
        }
      }
      throw error;
    }
  }

  /**
   * Manually refresh channels - fetches real names for any channels with placeholder names.
   * Uses Baileys newsletterMetadata to get the actual channel names.
   */
  async refreshChannels(accountId: string): Promise<number> {
    const channels = await this.channelCache.getChannelsForAccount(accountId);
    this.logger.log(`Refreshing ${channels.length} channels for account ${accountId}`);

    const userClient = this.accountClients.get(accountId);
    if (!userClient?.socket) {
      this.logger.warn(`No active socket for account ${accountId}, cannot refresh channel names`);
      return channels.length;
    }

    let updatedCount = 0;
    for (const channel of channels) {
      this.logger.debug(`Processing channel: ${channel.channelJid} (current name: "${channel.channelName}")`);
      
      // Only refresh channels with placeholder names
      if (channel.channelName === 'Unknown Chat' || !channel.channelName) {
        try {
          this.logger.debug(`Fetching metadata for channel ${channel.channelJid}...`);
          const metadata = await userClient.socket.newsletterMetadata('jid', channel.channelJid);
          
          // Name is nested in thread_metadata.name.text (actual response differs from TS types)
          const threadMeta = (metadata as any)?.thread_metadata;
          const channelName = threadMeta?.name?.text || (metadata as any)?.name;
          this.logger.debug(`Channel ${channel.channelJid} name from metadata: "${channelName}"`);
          
          if (channelName) {
            await this.channelCache.setChannelName(accountId, channel.channelJid, channelName);
            this.logger.log(`Updated channel name: ${channel.channelJid} -> "${channelName}"`);
            updatedCount++;
          } else {
            this.logger.warn(`No name in metadata for channel ${channel.channelJid}`);
          }
        } catch (error: any) {
          this.logger.warn(`Failed to fetch metadata for channel ${channel.channelJid}: ${error.message}`);
        }
      }
    }

    if (updatedCount > 0) {
      this.logger.log(`Refreshed ${updatedCount} channel names for account ${accountId}`);
    } else {
      this.logger.debug(`No channel names needed refreshing for account ${accountId}`);
    }

    return channels.length;
  }

  async disconnectAccount(accountId: string) {
    const userClient = this.accountClients.get(accountId);
    if (!userClient) {
      throw new Error('No client found for this user');
    }

    try {
      this.logger.log(`Disconnecting WhatsApp client for account ${accountId}`);

      if (userClient.socket) {
        await userClient.socket.logout();
        userClient.socket.end(undefined);
        userClient.socket = null;
      }

      await this.clientLifecycle.deleteAuthState(accountId);
      this.removeClient(accountId);

      this.logger.log(`WhatsApp client disconnected for account ${accountId}`);
      return { success: true, message: 'Disconnected successfully' };
    } catch (error: any) {
      this.logger.error(`Error disconnecting account ${accountId}: ${error.message}`);
      throw error;
    }
  }

  async simulateDisconnect(accountId: string) {
    const userClient = this.accountClients.get(accountId);
    if (!userClient) {
      throw new Error('No client found for this user');
    }

    this.logger.log(`Simulating disconnect for account ${accountId}`);
    userClient.isAuthenticated = false;
    this.connectionManager.stopKeepalive(accountId, userClient);
    this.emit('disconnected', { accountId, userId: userClient.userId, reason: 'SIMULATED' });
  }

  async forceCleanupAndReset(accountId: string): Promise<void> {
    this.removeClient(accountId);
    await this.clientLifecycle.deleteAuthState(accountId);
    this.logger.log(`Force cleanup and reset completed for account ${accountId}`);
  }

  private removeClient(accountId: string) {
    const userClient = this.accountClients.get(accountId);
    if (userClient) {
      try {
        this.connectionManager.stopKeepalive(accountId, userClient);
        this.connectionManager.cancelReconnectRetryTimer(accountId, userClient);

        if (userClient.socket) {
          userClient.socket.end(undefined);
          userClient.socket = null;
        }
      } catch (error: any) {
        this.logger.error(`Error destroying client for account ${accountId}: ${error.message}`);
      }
      this.accountClients.delete(accountId);
    }
  }

  /**
   * Extract phone number from socket.user and save to the WhatsApp account record.
   * In baileys, socket.user.id is like "1234567890:12@s.whatsapp.net" — we extract the number before ':'.
   */
  private async saveAccountPhoneNumber(accountId: string, socket: WASocket): Promise<void> {
    try {
      const userJid = socket.user?.id;
      if (!userJid) return;

      // Extract phone number: "1234567890:12@s.whatsapp.net" → "1234567890"
      const phoneNumber = userJid.split(':')[0].split('@')[0];
      if (!phoneNumber || !/^\d+$/.test(phoneNumber)) return;

      await this.prisma.whatsAppAccount.update({
        where: { id: accountId },
        data: { phoneNumber, updatedAt: new Date() },
      });
      this.logger.log(`Saved phone number for account ${accountId}: ${phoneNumber}`);
    } catch (error: any) {
      this.logger.debug(`Failed to save phone number for account ${accountId}: ${error.message}`);
    }
  }

  /**
   * Fetch the account owner's profile picture from WhatsApp when connection is established.
   * This ensures the profile picture is available in the dropdown without waiting for messages.
   */
  private async fetchAccountProfilePicture(
    accountId: string,
    userId: string,
    userClient: UserClient,
  ): Promise<void> {
    try {
      // Fetch the account's phone number from the database
      const account = await this.prisma.whatsAppAccount.findUnique({
        where: { id: accountId },
        select: { phoneNumber: true },
      });
      
      if (!account?.phoneNumber) {
        this.logger.debug(`No phone number found for account ${accountId}, skipping profile picture fetch`);
        return;
      }
      
      // The JID format is: phoneNumber@s.whatsapp.net
      const accountJid = `${account.phoneNumber}@s.whatsapp.net`;
      
      this.logger.debug(`Fetching profile picture for account ${accountId} (JID: ${accountJid})`);
      
      // Fetch and store the profile picture (fire-and-forget)
      await this.profilePictureService.refreshProfilePicture(accountId, userId, accountJid);
      
      this.logger.log(`Profile picture fetched for account ${accountId}`);
    } catch (error: any) {
      this.logger.debug(`Failed to fetch profile picture for account ${accountId}: ${error.message}`);
    }
  }
}
