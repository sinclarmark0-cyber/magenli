import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WAMessage, getContentType } from 'baileys';
import { WhatsAppManagerService } from './whatsapp-manager.service';
import { ContactCacheService } from './contact-cache.service';
import { MessageService } from '../message/message.service';
import { QueueService } from '../queue/queue.service';
import { MessageType } from '../../shared/prisma-types';

interface HistorySyncState {
  /** Per-chat message counts: chatId -> count of imported messages */
  chatCounts: Map<string, number>;
  /** Cleanup timer to remove state after sync is done */
  cleanupTimer: NodeJS.Timeout | null;
  /** Total messages imported for this account */
  totalImported: number;
  /** Total messages skipped (non-text, duplicates, over limit) */
  totalSkipped: number;
}

/** Generic chat names eligible for post-sync re-resolution (canonical case) */
const PLACEHOLDER_CHAT_NAMES = [
  'Group Chat',
  'WhatsApp User',
  'Unknown Chat',
  'Unknown Sender',
  'Group Member',
  'Unknown',
];

/**
 * Handles importing chat history on first-time WhatsApp account registration.
 *
 * When a new account scans its QR code for the first time, Baileys downloads
 * historical messages and delivers them via the `messaging-history.set` event.
 * This service listens for those events and imports TEXT messages (up to a
 * configurable limit per conversation) into the database, then queues them
 * for AI analysis.
 *
 * Non-text messages (images, audio, video, stickers, documents) are skipped
 * because their media is typically expired on WhatsApp servers.
 */
@Injectable()
export class WhatsAppHistorySyncService implements OnModuleInit {
  private readonly logger = new Logger(WhatsAppHistorySyncService.name);

  /** Max messages to import per chat (0 = disabled) */
  private readonly messagesPerChat: number;

  /** Accounts that are performing first-time sync */
  private readonly syncingAccounts = new Map<string, HistorySyncState>();

  /** In-flight state init per account (shared by concurrent chunks) */
  private readonly pendingStateInit = new Map<string, Promise<HistorySyncState | null>>();

  /** How long to keep sync state after last chunk (5 minutes) */
  private readonly CLEANUP_TIMEOUT_MS = 5 * 60 * 1000;

  constructor(
    private configService: ConfigService,
    private whatsappManagerService: WhatsAppManagerService,
    private messageService: MessageService,
    private queueService: QueueService,
    private contactCache: ContactCacheService,
  ) {
    this.messagesPerChat = parseInt(
      this.configService.get<string>('WHATSAPP_HISTORY_MESSAGES_PER_CHAT') || '0',
      10,
    );
  }

  onModuleInit() {
    if (this.messagesPerChat <= 0) {
      this.logger.log(
        'Chat history sync disabled (WHATSAPP_HISTORY_MESSAGES_PER_CHAT=0 or not set)',
      );
      return;
    }

    this.logger.log(
      `Chat history sync enabled: up to ${this.messagesPerChat} text messages per conversation`,
    );

    // Listen for first-time logins
    this.whatsappManagerService.on(
      'new-login',
      (data: { accountId: string; userId: string }) => {
        this.handleNewLogin(data.accountId, data.userId);
      },
    );

    // Listen for history sync chunks
    this.whatsappManagerService.on(
      'history-sync',
      (data: {
        accountId: string;
        userId: string;
        messages: WAMessage[];
        syncType: string;
      }) => {
        this.handleHistorySync(
          data.accountId,
          data.userId,
          data.messages,
          data.syncType,
        ).catch((error) => {
          this.logger.error(
            `Error processing history sync for account ${data.accountId}: ${error.message}`,
            error.stack,
          );
        });
      },
    );
  }

  /**
   * Track an account as doing first-time sync
   */
  private handleNewLogin(accountId: string, userId: string): void {
    this.logger.log(
      `New login detected for account ${accountId} (user ${userId}) — enabling history sync`,
    );

    this.syncingAccounts.set(accountId, {
      chatCounts: new Map(),
      cleanupTimer: null,
      totalImported: 0,
      totalSkipped: 0,
    });
  }

  /**
   * Create sync state for an account whose history chunk arrived without a
   * new-login event. The `new-login` event (Baileys' isNewLogin on connection
   * open) is easy to lose: WhatsApp often sends a 515 restartRequired right
   * after QR pairing, and the reconnect opens with isNewLogin=false. Fall
   * back to an explicit emptiness check — an account with zero persisted
   * messages receiving history chunks IS a first-time sync. Returns null for
   * established accounts (chunks should be skipped).
   */
  private async initSyncState(
    accountId: string,
    userId: string,
  ): Promise<HistorySyncState | null> {
    try {
      const hasMessages = await this.messageService.hasAnyMessages(accountId);
      if (hasMessages) {
        return null;
      }
      this.logger.warn(
        `History sync chunk for account ${accountId} arrived without a new-login event, ` +
          `but the account has no messages — treating as first-time sync`,
      );
      this.handleNewLogin(accountId, userId);
      return this.syncingAccounts.get(accountId)!;
    } finally {
      this.pendingStateInit.delete(accountId);
    }
  }

  /**
   * Process a chunk of historical messages from Baileys
   */
  private async handleHistorySync(
    accountId: string,
    userId: string,
    messages: WAMessage[],
    syncType: string,
  ): Promise<void> {
    let state = this.syncingAccounts.get(accountId);
    if (!state) {
      // Concurrent chunks must share ONE state init: awaiting the emptiness
      // check per chunk lets every in-flight chunk create its own state,
      // applying the per-chat cap once per chunk instead of per sync.
      let init = this.pendingStateInit.get(accountId);
      if (!init) {
        init = this.initSyncState(accountId, userId);
        this.pendingStateInit.set(accountId, init);
      }
      const resolved = await init;
      if (!resolved) {
        // Established account receiving late/duplicate chunks — skip.
        return;
      }
      state = resolved;
    }

    this.logger.log(
      `Processing history sync chunk for account ${accountId}: ` +
        `${messages.length} messages (syncType: ${syncType})`,
    );

    // Reset cleanup timer (new chunk arrived)
    this.resetCleanupTimer(accountId, state);

    let chunkImported = 0;
    let chunkSkipped = 0;

    for (const msg of messages) {
      try {
        const result = await this.processHistoryMessage(msg, accountId, userId, state);
        if (result === 'imported') {
          chunkImported++;
          state.totalImported++;
        } else {
          chunkSkipped++;
          state.totalSkipped++;
        }
      } catch (error: any) {
        chunkSkipped++;
        state.totalSkipped++;
        this.logger.warn(
          `Failed to process history message for account ${accountId}: ${error.message}`,
        );
      }
    }

    this.logger.log(
      `History sync chunk complete for account ${accountId}: ` +
        `${chunkImported} imported, ${chunkSkipped} skipped ` +
        `(running total: ${state.totalImported} imported, ${state.totalSkipped} skipped)`,
    );
  }

  /**
   * Process a single historical message.
   * Returns 'imported' if saved to DB, 'skipped' otherwise.
   */
  private async processHistoryMessage(
    msg: WAMessage,
    accountId: string,
    userId: string,
    state: HistorySyncState,
  ): Promise<'imported' | 'skipped'> {
    // --- Basic validation ---
    const chatId = msg.key?.remoteJid;
    const messageId = msg.key?.id;

    if (!chatId || !messageId) {
      return 'skipped';
    }

    // Skip status broadcasts
    if (chatId === 'status@broadcast') {
      return 'skipped';
    }

    // Skip WhatsApp Channel/Newsletter messages
    if (chatId.endsWith('@newsletter')) {
      return 'skipped';
    }

    // --- Check per-chat limit ---
    const currentCount = state.chatCounts.get(chatId) || 0;
    if (currentCount >= this.messagesPerChat) {
      return 'skipped';
    }

    // --- Only TEXT messages ---
    const messageContent = msg.message;
    if (!messageContent) {
      return 'skipped';
    }

    const contentType = getContentType(messageContent);
    let textContent: string | undefined;

    if (contentType === 'conversation') {
      textContent = messageContent.conversation || undefined;
    } else if (contentType === 'extendedTextMessage') {
      textContent = messageContent.extendedTextMessage?.text || undefined;
    } else {
      // Not a text message — skip
      return 'skipped';
    }

    if (!textContent || textContent.trim().length === 0) {
      return 'skipped';
    }

    // --- Duplicate check ---
    const whatsappMessageId = `${chatId}:${messageId}`;
    const exists = await this.messageService.messageExistsForAccount(
      accountId,
      whatsappMessageId,
    );
    if (exists) {
      return 'skipped';
    }

    // --- Extract metadata ---
    let senderId = msg.key.participant || chatId;

    // Resolve LID (Linked ID) to real phone number JID if possible
    if (this.whatsappManagerService.isLidJid(senderId)) {
      const resolved = this.whatsappManagerService.resolveContact(accountId, senderId);
      if (resolved?.jid) {
        senderId = resolved.jid;
      }
    }

    const senderName = this.extractSenderName(msg, accountId);
    const chatName = await this.extractChatName(msg, chatId, accountId);
    const timestamp = this.extractTimestamp(msg);
    const fromMe = msg.key.fromMe ?? false;

    // --- Save to database ---
    const dbMessage = await this.messageService.createMessage({
      userId,
      accountId,
      whatsappMessageId,
      chatId,
      chatName,
      senderId,
      senderName,
      timestamp,
      type: MessageType.TEXT,
      content: textContent,
      hasMedia: false,
      fromMe,
    });

    // --- Queue for AI analysis ---
    // Bulk import: skip the text-batching debounce window (processAfter = now).
    const queued = await this.queueService.sendToTextQueue(dbMessage.id, {
      chatId,
      accountId,
      immediate: true,
    });
    if (queued) {
      this.logger.debug(
        `Queued historical message ${dbMessage.id} for AI analysis (chat: ${chatId})`,
      );
    }

    // Update per-chat count
    state.chatCounts.set(chatId, currentCount + 1);

    return 'imported';
  }

  /**
   * Extract sender display name from a WAMessage.
   * Handles WhatsApp LID (Linked ID) anonymous identifiers.
   */
  private extractSenderName(msg: WAMessage, accountId: string): string {
    if (msg.pushName && msg.pushName.trim()) {
      return msg.pushName;
    }

    // Query contact cache for contact name (saved by account owner)
    const senderId = msg.key.participant || msg.key.remoteJid;
    if (!senderId) {
      return 'Unknown';
    }

    const cached = this.contactCache.getContact(accountId, senderId);
    if (cached?.name && cached.name.trim()) {
      return cached.name;
    }
    // Also try notify (push name from cache)
    if (cached?.notify && cached.notify.trim()) {
      return cached.notify;
    }

    // For group JIDs (very long numbers), return generic name
    if (senderId.endsWith('@g.us')) {
      return 'Group Member';
    }

    // Check if this is a LID (Linked ID) — an anonymous WhatsApp identifier
    if (this.whatsappManagerService.isLidJid(senderId)) {
      const resolved = this.whatsappManagerService.resolveContact(accountId, senderId);
      if (resolved) {
        if (resolved.name?.trim()) return resolved.name;
        if (resolved.notify?.trim()) return resolved.notify;
        if (resolved.jid) {
          const phone = resolved.jid.split('@')[0];
          if (phone.match(/^\d+$/)) return `+${phone}`;
        }
      }
      return 'WhatsApp User';
    }

    // Extract phone number
    const phone = senderId.split('@')[0];
    if (phone && phone.match(/^\d+$/) && phone.length <= 15) {
      return `+${phone}`;
    }

    return phone || 'Unknown';
  }

  /**
   * Extract chat name. Mirrors MessageIngestionService.extractChatName so
   * imported history gets the same names as live traffic: group metadata via
   * the shared resolver (the bare group cache is empty right after pairing),
   * then pushName for incoming private chats, then the contact cache.
   */
  private async extractChatName(
    msg: WAMessage,
    chatId: string,
    accountId: string,
  ): Promise<string> {
    if (chatId.endsWith('@g.us')) {
      const socketName = await this.whatsappManagerService.getChatName(accountId, chatId);
      if (socketName) {
        return socketName;
      }
      return 'Group Chat';
    }

    // Individual chat — incoming messages carry the correspondent's push name.
    // When fromMe=true, pushName is the MONITORED USER'S own name — skip it.
    if (!msg.key.fromMe && msg.pushName && msg.pushName.trim()) {
      return msg.pushName.trim();
    }

    // Contact cache (hydrated from DB at boot, refreshed by contacts.upsert)
    const cached = this.contactCache.getContact(accountId, chatId);
    if (cached?.name && cached.name.trim()) {
      return cached.name.trim();
    }
    if (cached?.notify && cached.notify.trim()) {
      return cached.notify.trim();
    }

    // Check if chat ID is a LID (Linked ID)
    if (this.whatsappManagerService.isLidJid(chatId)) {
      const resolved = this.contactCache.resolveContact(accountId, chatId);
      if (resolved) {
        if (resolved.name?.trim()) return resolved.name;
        if (resolved.notify?.trim()) return resolved.notify;
        if (resolved.jid) {
          const phone = resolved.jid.split('@')[0];
          if (phone.match(/^\d+$/)) return `+${phone}`;
        }
      }
      return 'WhatsApp User';
    }

    // Individual chat — format phone number
    const phone = chatId.split('@')[0];
    if (phone && phone.match(/^\d+$/) && phone.length <= 15) {
      return `+${phone}`;
    }

    return phone || 'Unknown Chat';
  }

  /**
   * Extract timestamp from WAMessage
   */
  private extractTimestamp(msg: WAMessage): Date {
    const ts = msg.messageTimestamp;
    if (!ts) {
      return new Date();
    }

    // messageTimestamp can be number (seconds) or Long object
    const seconds = typeof ts === 'number' ? ts : Number(ts);
    return new Date(seconds * 1000);
  }

  /**
   * Reset the cleanup timer for an account's sync state.
   * After CLEANUP_TIMEOUT_MS with no new chunks, the state is removed.
   */
  private resetCleanupTimer(accountId: string, state: HistorySyncState): void {
    if (state.cleanupTimer) {
      clearTimeout(state.cleanupTimer);
    }

    state.cleanupTimer = setTimeout(() => {
      this.logger.log(
        `History sync complete for account ${accountId}: ` +
          `${state.totalImported} messages imported across ${state.chatCounts.size} chats, ` +
          `${state.totalSkipped} skipped`,
      );
      this.syncingAccounts.delete(accountId);
      this.backfillChatNames(accountId).catch((err) =>
        this.logger.warn(
          `Chat-name backfill failed for account ${accountId}: ${err instanceof Error ? err.message : err}`,
        ),
      );
    }, this.CLEANUP_TIMEOUT_MS);
  }

  /**
   * Re-resolve placeholder chat names once a sync settles. Chunk processing
   * races contact/group metadata arrival, so early imports can land with
   * generic names; by cleanup time the caches are warm and group metadata
   * fetches (spread out, one per chat) succeed.
   */
  private async backfillChatNames(accountId: string): Promise<void> {
    const chats = await this.messageService.findChatIdsWithChatNames(
      accountId,
      PLACEHOLDER_CHAT_NAMES,
    );

    let updated = 0;
    for (const chatId of chats) {
      let name: string | null = null;

      if (chatId.endsWith('@g.us')) {
        name = await this.whatsappManagerService.getChatName(accountId, chatId);
        // Be gentle with WhatsApp: sequential live metadata fetches
        await new Promise((resolve) => setTimeout(resolve, 250));
      } else {
        const contact = this.whatsappManagerService.isLidJid(chatId)
          ? this.contactCache.resolveContact(accountId, chatId)
          : this.contactCache.getContact(accountId, chatId);
        name = contact?.name?.trim() || contact?.notify?.trim() || null;
      }

      if (
        !name ||
        PLACEHOLDER_CHAT_NAMES.some((p) => p.toLowerCase() === name!.toLowerCase())
      ) {
        continue;
      }
      updated += await this.messageService.updateChatNameForChat(accountId, chatId, name);
    }

    if (updated > 0) {
      this.logger.log(
        `Chat-name backfill for account ${accountId}: renamed ${updated} message(s) across ${chats.length} placeholder chat(s)`,
      );
    }
  }
}
