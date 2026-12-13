import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WhatsAppManagerService } from './whatsapp-manager.service';
import { WhatsAppMessageOperationsService } from './whatsapp-message-operations.service';
import { ProfilePictureService } from './profile-picture.service';
import { ChannelCacheService } from './channel-cache.service';
import { ContactCacheService } from './contact-cache.service';
import { MessageService } from '../message/message.service';
import { LocalMediaService } from '../media-storage/local-media.service';
import { QueueService } from '../queue/queue.service';
import { ConfigService as AppConfigService } from '../config/config.service';
import { PrismaService } from '../../database/prisma.service';
import { MessageType, HarmCategory } from '../../shared/prisma-types';
import { AdapterMessage } from './whatsapp-adapter.types';
import { isMatch } from '../../utils/hebrew-text-utils';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

interface RateLimitBucket {
  tokens: number;
  lastRefill: number;
}

interface RateLimitState {
  lastNotificationSent: number;
  isThrottled: boolean;
}

/**
 * Message ingestion service with rate limiting to prevent database overload
 */
@Injectable()
export class MessageIngestionService implements OnModuleInit {
  private readonly logger = new Logger(MessageIngestionService.name);
  private readonly tempDir: string;

  // Rate limiting configuration
  private readonly rateLimiters = new Map<string, RateLimitBucket>();
  private readonly rateLimitStates = new Map<string, RateLimitState>();
  private readonly MAX_MESSAGES_PER_MINUTE: number;
  private readonly REFILL_RATE: number; // Tokens added per second
  private readonly BUCKET_SIZE: number; // Maximum tokens (burst capacity)

  // Rate limit notification throttling (1 notification per minute per account)
  private readonly RATE_LIMIT_NOTIFICATION_COOLDOWN = 60 * 1000; // 1 minute in ms

  constructor(
    private whatsappManagerService: WhatsAppManagerService,
    private whatsappMessageOperations: WhatsAppMessageOperationsService,
    private profilePictureService: ProfilePictureService,
    private channelCacheService: ChannelCacheService,
    private contactCache: ContactCacheService,
    private messageService: MessageService,
    private localMediaService: LocalMediaService,
    private queueService: QueueService,
    private configService: ConfigService,
    private appConfigService: AppConfigService,
    private prisma: PrismaService,
    private notificationsGateway: NotificationsGateway,
  ) {
    this.tempDir = path.join(os.tmpdir(), 'whatsapp-media');

    // Rate limiting: Default 60 messages per minute per user (configurable)
    this.MAX_MESSAGES_PER_MINUTE = parseInt(
      this.configService.get<string>('MESSAGE_RATE_LIMIT_PER_MINUTE') || '60',
      10
    );
    this.BUCKET_SIZE = this.MAX_MESSAGES_PER_MINUTE;
    this.REFILL_RATE = this.MAX_MESSAGES_PER_MINUTE / 60; // Tokens per second

    this.logger.log(
      `Message rate limiting configured: ${this.MAX_MESSAGES_PER_MINUTE} messages/minute per account`
    );
  }

  async onModuleInit() {
    // Ensure temp directory exists
    try {
      await fs.mkdir(this.tempDir, { recursive: true });
    } catch (error: any) {
      this.logger.warn(`Failed to create temp directory: ${error.message}`);
    }

    // Listen for WhatsApp messages from all accounts
    try {
      this.whatsappManagerService.on('message', async (data: { accountId: string; userId: string; message: AdapterMessage }) => {
        const { accountId, userId, message } = data;
        try {
          await this.handleMessage(message, accountId, userId);
        } catch (error: any) {
          this.logger.error(`Error handling message for account ${accountId} (user ${userId}): ${error.message}`, error.stack);
        }
      });

      this.whatsappManagerService.on(
        'whatsapp-revoke',
        async (data: { accountId: string; userId: string; whatsappMessageId: string; whatsappMessageIdAlt?: string }) => {
          try {
            await this.handleWhatsappRevoke(data);
          } catch (error: any) {
            this.logger.error(
              `Error handling WhatsApp revoke for account ${data.accountId} (user ${data.userId}): ${error.message}`,
              error.stack,
            );
          }
        },
      );

      this.logger.log('Message ingestion service initialized with multi-account support (Baileys)');
    } catch (error: any) {
      this.logger.warn(`Failed to setup message listener: ${error.message}. WhatsApp manager may not be initialized yet.`);
    }
  }

  /**
   * Check if message ingestion is allowed for this account (rate limiting)
   * Uses token bucket algorithm for smooth rate limiting with burst capacity
   */
  private checkRateLimit(accountId: string, userId: string): boolean {
    const now = Date.now();
    let bucket = this.rateLimiters.get(accountId);

    if (!bucket) {
      // Initialize bucket for new account
      bucket = {
        tokens: this.BUCKET_SIZE,
        lastRefill: now,
      };
      this.rateLimiters.set(accountId, bucket);
    }

    // Refill tokens based on time elapsed
    const elapsedSeconds = (now - bucket.lastRefill) / 1000;
    const tokensToAdd = elapsedSeconds * this.REFILL_RATE;
    bucket.tokens = Math.min(this.BUCKET_SIZE, bucket.tokens + tokensToAdd);
    bucket.lastRefill = now;

    // Check if we have tokens available
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;

      // Check if we were previously throttled and should send recovery notification
      const state = this.rateLimitStates.get(accountId);
      if (state?.isThrottled) {
        const timeSinceNotification = now - state.lastNotificationSent;
        if (timeSinceNotification >= this.RATE_LIMIT_NOTIFICATION_COOLDOWN) {
          this.notificationsGateway.emitNotificationToUser(userId, {
            type: 'success',
            title: 'Message Processing Resumed',
            message: 'Your messages are now being processed normally.',
            data: { accountId },
          });
          this.logger.log(`Rate limit recovered for account ${accountId} (user ${userId})`);
          state.isThrottled = false;
        }
      }

      return true; // Allow message
    }

    // Rate limit exceeded - check if we should notify user
    const state = this.rateLimitStates.get(accountId) || { lastNotificationSent: 0, isThrottled: false };
    const timeSinceNotification = now - state.lastNotificationSent;

    if (!state.isThrottled || timeSinceNotification >= this.RATE_LIMIT_NOTIFICATION_COOLDOWN) {
      // Send notification to user
      this.notificationsGateway.emitNotificationToUser(userId, {
        type: 'warning',
        title: 'Message Rate Limit Exceeded',
        message: `You've exceeded the message processing limit (${this.MAX_MESSAGES_PER_MINUTE} messages/minute). Some messages are being temporarily skipped. Processing will resume automatically in a few seconds.`,
        data: { accountId, limit: this.MAX_MESSAGES_PER_MINUTE },
      });

      this.logger.warn(
        `Rate limit exceeded for account ${accountId} (user ${userId}): notification sent to user. ` +
        `Limit: ${this.MAX_MESSAGES_PER_MINUTE} messages/minute`
      );

      // Update state
      state.lastNotificationSent = now;
      state.isThrottled = true;
      this.rateLimitStates.set(accountId, state);
    }

    return false;
  }

  /**
   * Handle incoming WhatsApp message for a specific account.
   * Public so E2E test endpoints can drive the same ingestion path.
   */
  public async simulateMessage(
    message: AdapterMessage,
    accountId: string,
    userId: string,
    options?: { skipRateLimit?: boolean },
  ) {
    try {
      // Generate a composite whatsappMessageId that's unique per account
      // Format: {remoteJid}:{messageId} - this ensures uniqueness when combined with accountId
      const whatsappMessageId = `${message.from}:${message.id}`;

      // Log message receipt
      this.logger.log(`📨 Message received from ${message.from} (type: ${message.type}) for account ${accountId}`);

      // Skip system/protocol messages with unknown type and no content
      // These are typically sent during initial WhatsApp connection/sync
      if (message.type === 'unknown' && !message.body && !message.hasMedia) {
        this.logger.debug(`Skipping empty system message: ${whatsappMessageId} for account ${accountId}`);
        return;
      }

      // Rate limiting: Check if account has exceeded message ingestion limit
      // (skipped for E2E simulated messages so tests are deterministic)
      if (!options?.skipRateLimit && !this.checkRateLimit(accountId, userId)) {
        this.logger.warn(
          `Rate limit exceeded for account ${accountId} (user ${userId}): dropping message ${whatsappMessageId}. ` +
          `Limit: ${this.MAX_MESSAGES_PER_MINUTE} messages/minute`
        );
        return;
      }

      // Skip messages that were sent by the bot (automated messages)
      if (message.fromMe && this.whatsappManagerService.isBotSentMessage(accountId, message.id)) {
        this.logger.debug(`Skipping bot-sent message: ${whatsappMessageId} for account ${accountId}`);
        return;
      }

      // Additional safety check: Skip alert messages by detecting the alert prefix
      if (message.fromMe && message.body && message.body.startsWith('🚨 *HARMFUL CONTENT DETECTED*')) {
        this.logger.debug(`Skipping alert message: ${whatsappMessageId} for account ${accountId}`);
        return;
      }

      // Check if message already exists for this account
      const exists = await this.messageService.messageExistsForAccount(accountId, whatsappMessageId);
      if (exists) {
        this.logger.debug(`Message ${whatsappMessageId} already exists, skipping for account ${accountId}`);
        return;
      }

      // Extract message metadata
      const chatId = message.from;
      let senderId = message.participant || message.from;
      const originalLidSenderId = this.whatsappManagerService.isLidJid(senderId) ? senderId : undefined;

      // Resolve LID (Linked ID) to real phone number JID if possible
      if (originalLidSenderId) {
        const resolved = this.whatsappManagerService.resolveContact(accountId, senderId);
        if (resolved?.jid) {
          senderId = resolved.jid;
        } else {
          // Fallback: Baileys' own lidMapping store (populated from message
          // traffic without emitting events, so the contact cache can miss)
          const pnJid = await this.whatsappManagerService.resolveLidToPn(
            accountId,
            userId,
            senderId,
          );
          if (pnJid) {
            senderId = pnJid;
          }
        }
      }

      const senderName = this.extractSenderName(message, accountId);
      const chatName = await this.extractChatName(message, accountId);
      const timestamp = new Date(message.timestamp);

      // Check exclusion settings - skip messages from excluded contacts or groups
      const config = await this.appConfigService.getConfig(accountId);

      // Handle WhatsApp Channel/Newsletter messages
      if (chatId?.endsWith('@newsletter')) {
        // Always cache channel info when we see a message from it
        if (chatName) {
          this.channelCacheService.setChannelName(accountId, chatId, chatName).catch((err) => {
            this.logger.warn(`Failed to cache channel name: ${err.message}`);
          });
        }

        // Skip processing the message content if configured
        if (config.skipChannels) {
          this.logger.debug(`Skipping channel/newsletter message from ${chatId} (account ${accountId})`);
          return;
        }
      }

      const excludedContacts = config.excludedContacts || [];
      const excludedGroups = config.excludedGroups || [];

      // Check if sender name matches any excluded contact (partial matching with Hebrew support)
      if (excludedContacts.length > 0 && senderName) {
        const isExcluded = excludedContacts.some(contact => isMatch(contact, senderName));
        if (isExcluded) {
          this.logger.debug(`Skipping message from excluded contact: ${senderName} (account ${accountId})`);
          return;
        }
      }

      // Check if chat name matches any excluded group (partial matching with Hebrew support)
      if (excludedGroups.length > 0 && chatName) {
        const isExcluded = excludedGroups.some(group => isMatch(group, chatName));
        if (isExcluded) {
          this.logger.debug(`Skipping message from excluded group: ${chatName} (account ${accountId})`);
          return;
        }
      }

      // Determine message type
      let messageType: MessageType;
      let content: string | undefined;
      let hasMedia = message.hasMedia;
      let mediaKey: string | undefined;

      switch (message.type) {
        case 'text':
          messageType = MessageType.TEXT;
          content = message.body;
          break;
        case 'image':
          messageType = MessageType.IMAGE;
          content = message.body; // Caption
          if (message.media) {
            mediaKey = await this.processMedia(message.media, whatsappMessageId, accountId, 'image');
          }
          break;
        case 'audio':
        case 'ptt':
          messageType = MessageType.AUDIO;
          if (message.media) {
            mediaKey = await this.processMedia(message.media, whatsappMessageId, accountId, 'audio');
          }
          break;
        case 'video':
          messageType = MessageType.VIDEO;
          content = message.body; // Caption
          if (message.media) {
            mediaKey = await this.processMedia(message.media, whatsappMessageId, accountId, 'video');
          }
          break;
        case 'poll':
          messageType = MessageType.POLL;
          content = message.body; // Poll question
          break;
        case 'sticker':
          messageType = MessageType.STICKER;
          content = message.body;
          if (message.media) {
            mediaKey = await this.processMedia(message.media, whatsappMessageId, accountId, 'image');
          }
          break;
        case 'document':
        default:
          // Treat other types as text
          messageType = MessageType.TEXT;
          content = message.body;
          hasMedia = false;
          break;
      }

      // hasMedia should reflect whether we actually have media stored (not just expected from message type)
      // This handles cases where media download failed in whatsapp-message-operations.service
      const actuallyHasMedia = hasMedia && !!mediaKey;

      if (hasMedia && !actuallyHasMedia) {
        this.logger.warn(`Media expected but not available for ${messageType} message ${whatsappMessageId} (account ${accountId}) - download may have failed`);
      }

      // Fetch profile pictures for sender and chat
      let senderProfilePicUrl: string | null = null;
      let chatProfilePicUrl: string | null = null;

      try {
        const socket = await this.whatsappManagerService.getClientForAccount(accountId, userId);
        if (socket) {
          senderProfilePicUrl = await this.whatsappMessageOperations.fetchProfilePictureUrl(
            senderId,
            socket,
          );
          if (chatId.endsWith('@g.us')) {
            chatProfilePicUrl = await this.whatsappMessageOperations.fetchProfilePictureUrl(
              chatId,
              socket,
            );
          }
        }
      } catch (error: any) {
        this.logger.debug(`Failed to fetch profile pictures for message ${whatsappMessageId}: ${error.message}`);
      }

      // Persist profile pictures to storage (fire-and-forget) so they survive CDN URL expiry
      if (senderProfilePicUrl) {
        this.profilePictureService.saveFromUrl(accountId, senderId, senderProfilePicUrl).catch((err: any) => {
          this.logger.debug(`Failed to persist sender profile picture for ${senderId}: ${err.message}`);
        });
        // If sender was a resolved LID, also store under the original @lid JID
        // so lookups by either JID will succeed (LID resolution is volatile/in-memory)
        if (originalLidSenderId && originalLidSenderId !== senderId) {
          this.profilePictureService.saveFromUrl(accountId, originalLidSenderId, senderProfilePicUrl).catch((err: any) => {
            this.logger.debug(`Failed to persist LID profile picture for ${originalLidSenderId}: ${err.message}`);
          });
        }
      }
      if (chatProfilePicUrl && chatId.endsWith('@g.us')) {
        this.profilePictureService.saveFromUrl(accountId, chatId, chatProfilePicUrl).catch((err: any) => {
          this.logger.debug(`Failed to persist chat profile picture for ${chatId}: ${err.message}`);
        });
      }

      // Create message in database with account context
      const dbMessage = await this.messageService.createMessage({
        userId,
        accountId,
        whatsappMessageId,
        chatId,
        chatName,
        senderId,
        senderName,
        senderProfilePicUrl,
        chatProfilePicUrl,
        timestamp,
        type: messageType,
        content,
        mediaUrl: mediaKey ? this.localMediaService.getMediaUrl(mediaKey) : undefined,
        mediaKey,
        hasMedia: actuallyHasMedia,
        fromMe: message.fromMe ?? false,
      });

      const contentPreview = content ? ` - "${content.substring(0, 50)}${content.length > 50 ? '...' : ''}"` : '';
      this.logger.log(`💾 Saved ${messageType} message from ${senderName} for account ${accountId}${contentPreview}`);

      // Handle poll detection immediately (no queue needed for POLL category detection)
      // Two-phase processing:
      // 1) Create POLL detection for instant notifications
      // 2) Queue poll text for AI analysis to check for harmful content
      if (messageType === MessageType.POLL) {
        // Check if POLL category is enabled for this account
        if (!config.enabledCategories.includes('POLL')) {
          this.logger.debug(`POLL category disabled for account ${accountId}, skipping detection`);
          return;
        }

        try {
          await this.prisma.detection.create({
            data: {
              userId,
              accountId,
              messageId: dbMessage.id,
              category: HarmCategory.POLL,
              confidence: 100,
              reasoning: 'WhatsApp poll detected',
              contextMessages: '[]',
              isForwarded: false,
            },
          });

          this.logger.log(`Created poll detection for message ${dbMessage.id} (account ${accountId})`);
        } catch (error: any) {
          this.logger.error(`Failed to create poll detection: ${error.message}`, error.stack);
        }

        // Also queue poll text for AI analysis to check if content is harmful
        // This enables conditional deletion: polls are only deleted from WhatsApp
        // if the poll question itself contains harmful content (bullying, violence, etc.)
        if (content && content.trim().length > 0) {
          const sent = await this.queueService.sendToTextQueue(dbMessage.id, { chatId, accountId });
          if (sent) this.logger.log(`📤 Queued POLL text for harmful content analysis`);
        }

        await this.messageService.markAsAnalyzed(dbMessage.id);
        return;
      }

      // Route message based on type for this account (pass config to avoid duplicate fetch)
      await this.routeMessage(dbMessage.id, messageType, message, accountId, userId, config, chatId);
    } catch (error: any) {
      this.logger.error(`Failed to ingest message for account ${accountId} (user ${userId}): ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Event handler wrapper that enforces rate limiting for real WhatsApp messages.
   */
  private async handleMessage(message: AdapterMessage, accountId: string, userId: string) {
    return this.simulateMessage(message, accountId, userId);
  }

  /**
   * WhatsApp delete-for-everyone: mark stored row and finish analysis if it was still pending.
   * Exclusion rules are not re-checked — the message was already accepted when first ingested.
   */
  private async handleWhatsappRevoke(data: {
    accountId: string;
    userId: string;
    whatsappMessageId: string;
    whatsappMessageIdAlt?: string;
  }) {
    const { accountId, whatsappMessageId, whatsappMessageIdAlt } = data;

    let row = await this.messageService.getMessageByWhatsAppIdForAccount(accountId, whatsappMessageId);
    if (!row && whatsappMessageIdAlt) {
      row = await this.messageService.getMessageByWhatsAppIdForAccount(accountId, whatsappMessageIdAlt);
    }
    if (!row) {
      this.logger.debug(
        `Revoke for unknown message ${whatsappMessageId}${whatsappMessageIdAlt ? ` / ${whatsappMessageIdAlt}` : ''} (account ${accountId})`,
      );
      return;
    }

    if (!row.revokedOnWhatsAppAt) {
      await this.prisma.message.update({
        where: { id: row.id },
        data: { revokedOnWhatsAppAt: new Date() },
      });
    }

    if (row.isAnalyzed) {
      return;
    }

    const refreshed = await this.prisma.message.findUnique({
      where: { id: row.id },
    });
    if (!refreshed || refreshed.isAnalyzed) {
      return;
    }

    const queued = await this.enqueueStoredMessageForAnalysis(refreshed);
    if (queued) {
      this.logger.log(`📤 Re-queued revoked message ${refreshed.id} for analysis (account ${accountId})`);
    }
  }

  /**
   * Queue analysis from DB fields only (no media forward). Used when a revoke arrives before analysis completed.
   */
  private async enqueueStoredMessageForAnalysis(row: {
    id: string;
    type: string;
    content: string | null;
    mediaKey: string | null;
    hasMedia: boolean;
    accountId: string;
    chatId: string;
  }): Promise<boolean> {
    const t = row.type as MessageType;

    // Look up account language preference for vision analysis
    let language: string | undefined;
    try {
      const config = await this.appConfigService.getConfig(row.accountId);
      language = config.language;
    } catch {
      // If config lookup fails, proceed without language (defaults to English)
    }

    switch (t) {
      case MessageType.VIDEO:
        return row.mediaKey ? this.queueService.sendToVideoQueue(row.id, language) : false;
      case MessageType.AUDIO:
        return row.mediaKey ? this.queueService.sendToAudioQueue(row.id) : false;
      case MessageType.IMAGE:
      case MessageType.STICKER:
        return row.mediaKey ? this.queueService.sendToImageQueue(row.id, language) : false;
      case MessageType.POLL:
        return row.content?.trim()
          ? this.queueService.sendToTextQueue(row.id, { chatId: row.chatId, accountId: row.accountId })
          : false;
      case MessageType.TEXT:
      default:
        if (row.content?.trim()) {
          return this.queueService.sendToTextQueue(row.id, { chatId: row.chatId, accountId: row.accountId });
        }
        return false;
    }
  }

  /**
   * Extract sender name from message.
   * Handles WhatsApp LID (Linked ID) anonymous identifiers by resolving them
   * to real names/phone numbers via the contacts cache.
   */
  private extractSenderName(message: AdapterMessage, accountId: string): string {
    // Prefer pushName (WhatsApp display name) if available
    if (message.pushName && message.pushName.trim()) {
      return message.pushName;
    }

    // Query contact cache for contact name (saved by account owner)
    const senderId = message.participant || message.from;
    const cached = this.contactCache.getContact(accountId, senderId);
    if (cached?.name && cached.name.trim()) {
      return cached.name;
    }
    // Also try notify (push name from cache)
    if (cached?.notify && cached.notify.trim()) {
      return cached.notify;
    }

    // For group messages, use participant (actual sender in group)
    // If participant is not available (e.g., polls, system messages), don't fall back to 'from' (group JID)
    if (!message.participant && message.from.endsWith('@g.us')) {
      return 'Group Member';
    }

    // For individual chats or when we have a participant
    const idToUse = senderId;

    // Check if this is a LID (Linked ID) — an anonymous WhatsApp identifier
    // LIDs look like "12345678901@lid" and are NOT real phone numbers
    if (this.whatsappManagerService.isLidJid(idToUse)) {
      const resolved = this.whatsappManagerService.resolveContact(accountId, idToUse);
      if (resolved) {
        // Prefer name, then notify (push name), then formatted phone from real JID
        if (resolved.name?.trim()) return resolved.name;
        if (resolved.notify?.trim()) return resolved.notify;
        if (resolved.jid) {
          const phone = resolved.jid.split('@')[0];
          if (phone.match(/^\d+$/)) return `+${phone}`;
        }
      }
      // Unresolved LID — show generic label instead of fake phone number
      return 'WhatsApp User';
    }

    // Try to extract phone number for display
    if (idToUse.includes('@')) {
      const phone = idToUse.split('@')[0];

      // Check if this looks like a group JID (very long number, >15 digits)
      // This is a safety check in case a group JID slips through
      if (phone.length > 15 && phone.match(/^\d+$/)) {
        return 'Group Member';
      }

      // Format phone number for better readability (add + prefix if it looks like a phone)
      if (phone.match(/^\d+$/)) {
        return `+${phone}`;
      }
      return phone;
    }

    return idToUse || 'Unknown';
  }

  /**
   * Extract chat name from message
   */
  private async extractChatName(message: AdapterMessage, accountId: string): Promise<string> {
    const chatId = message.from;

    // Try to get chat name from socket (for groups)
    const socketName = await this.whatsappManagerService.getChatName(accountId, chatId);
    if (socketName) {
      return socketName;
    }

    // Fallback: Check if it's a group
    if (chatId.endsWith('@g.us')) {
      // Group chat - group metadata unavailable, use generic name
      // This happens when: socket is disconnected, rate limited, or group metadata fetch failed
      this.logger.debug(`Group metadata unavailable for ${chatId}, using generic name`);
      return 'Group Chat';
    }

    // Individual chat - try to use push name, fallback to formatted phone
    // CRITICAL: When fromMe=true, pushName is the MONITORED USER'S own name,
    // not the correspondent's name. Only use pushName for incoming messages.
    if (!message.fromMe && message.pushName && message.pushName.trim()) {
      return message.pushName;
    }

    // For outgoing messages (fromMe=true) or when pushName is missing,
    // look up the correspondent's name from the contact cache
    const cached = this.contactCache.getContact(accountId, chatId);
    if (cached?.name && cached.name.trim()) {
      return cached.name;
    }
    if (cached?.notify && cached.notify.trim()) {
      return cached.notify;
    }

    // Check if chat ID is a LID (Linked ID)
    if (this.whatsappManagerService.isLidJid(chatId)) {
      const resolved = this.whatsappManagerService.resolveContact(accountId, chatId);
      if (resolved) {
        if (resolved.name?.trim()) return resolved.name;
        if (resolved.notify?.trim()) return resolved.notify;
        if (resolved.jid) {
          const phone = resolved.jid.split('@')[0];
          if (phone.match(/^\d+$/)) return `+${phone}`;
        }
      }

      // Fallback: use the most recent non-generic chat name already stored for this LID.
      // The in-memory contact cache is populated asynchronously, so messages processed
      // before the LID-to-contact mapping arrives would otherwise default to "WhatsApp User".
      const lastKnownName = await this.getLastKnownChatName(accountId, chatId);
      if (lastKnownName) {
        return lastKnownName;
      }

      return 'WhatsApp User';
    }

    // Format phone number
    const phone = chatId.split('@')[0];

    // Safety check: if this looks like a group JID (>15 digits), it's not a real phone
    if (phone.length > 15 && phone.match(/^\d+$/)) {
      return 'Unknown Chat';
    }

    if (phone.match(/^\d+$/)) {
      return `+${phone}`;
    }

    return phone;
  }

  /**
   * Find the most recent non-generic chat name stored for a given chatId.
   * Used as a fallback when the in-memory contact cache cannot resolve a LID.
   */
  private async getLastKnownChatName(accountId: string, chatId: string): Promise<string | null> {
    try {
      const genericNames = new Set([
        'whatsapp user',
        'group chat',
        'unknown chat',
        'unknown sender',
        'group member',
        'unknown',
      ]);

      const recentMessage = await this.prisma.message.findFirst({
        where: {
          accountId,
          chatId,
          chatName: { not: null },
        },
        orderBy: { timestamp: 'desc' },
        select: { chatName: true },
      });

      const name = recentMessage?.chatName?.trim();
      if (name && !genericNames.has(name.toLowerCase())) {
        return name;
      }

      return null;
    } catch (error: any) {
      this.logger.debug(`Failed to get last known chat name for ${chatId}: ${error.message}`);
      return null;
    }
  }

  /**
   * Process media file: save to local storage
   */
  private async processMedia(
    media: { data: Buffer; mimetype: string; filename?: string },
    messageId: string,
    accountId: string,
    mediaType: 'image' | 'audio' | 'video',
  ): Promise<string> {
    try {
      this.logger.debug(`Processing ${mediaType} media with MIME type: ${media.mimetype || 'unknown'}`);

      const extension = this.getExtensionFromMimetype(media.mimetype);
      this.logger.debug(`Resolved extension: ${extension}`);

      const mediaKey = this.localMediaService.generateMediaKey(accountId, messageId, mediaType, extension);

      await this.localMediaService.saveMedia(media.data, mediaKey, media.mimetype);

      return mediaKey;
    } catch (error: any) {
      this.logger.error(`Failed to process media: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Get file extension from MIME type
   */
  private getExtensionFromMimetype(mimetype: string): string {
    if (!mimetype || mimetype === 'application/octet-stream') {
      return 'ogg'; // WhatsApp PTT is typically Opus in OGG container
    }

    const mimeMap: Record<string, string> = {
      // Images
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/gif': 'gif',
      'image/webp': 'webp',

      // Audio
      'audio/ogg': 'ogg',
      'audio/opus': 'ogg',
      'audio/ogg; codecs=opus': 'ogg',
      'audio/mpeg': 'mp3',
      'audio/mp3': 'mp3',
      'audio/mp4': 'm4a',
      'audio/aac': 'aac',
      'audio/x-m4a': 'm4a',
      'audio/wav': 'wav',
      'audio/webm': 'webm',

      // Video
      'video/mp4': 'mp4',
      'video/quicktime': 'mov',
      'video/x-msvideo': 'avi',
    };

    const ext = mimeMap[mimetype.toLowerCase()];
    if (ext) return ext;

    if (mimetype.toLowerCase().startsWith('audio/')) {
      return 'ogg';
    }

    return 'bin';
  }

  /**
   * Route message to appropriate queue or handler based on type for a specific account
   * Config is passed as parameter to avoid duplicate database fetch (was fetched in handleMessage)
   */
  private async routeMessage(
    messageId: string,
    messageType: MessageType,
    adapterMessage: AdapterMessage,
    accountId: string,
    userId: string,
    config: Awaited<ReturnType<typeof this.appConfigService.getConfig>>,
    chatId?: string,
  ) {
    const alertRecipient = config.alertRecipient;

    switch (messageType) {
      case MessageType.VIDEO:
        // Forward video immediately to alert contact if enabled
        if (config.forwardVideos && alertRecipient && adapterMessage.media) {
          try {
            await this.whatsappManagerService.sendMedia(
              accountId,
              alertRecipient,
              adapterMessage.media.data,
              adapterMessage.media.mimetype,
              adapterMessage.body, // Caption
            );

            this.logger.log(`Video forwarded for account ${accountId} to ${alertRecipient}`);
          } catch (error: any) {
            this.logger.error(`Failed to forward video for account ${accountId}: ${error.message}`, error.stack);
          }
        } else if (!config.forwardVideos) {
          this.logger.debug(`Video forwarding is disabled for user ${userId}, skipping video ${messageId}`);
        }
        
        // Queue video for AI analysis (frame extraction + vision analysis)
        {
          const sent = await this.queueService.sendToVideoQueue(messageId, config.language);
          if (sent) this.logger.log(`📤 Queued VIDEO message for analysis`);
        }
        break;

      case MessageType.TEXT:
        {
          const sent = await this.queueService.sendToTextQueue(messageId, { chatId, accountId });
          if (sent) this.logger.log(`📤 Queued TEXT message for analysis`);
        }
        break;

      case MessageType.AUDIO:
        {
          const sent = await this.queueService.sendToAudioQueue(messageId);
          if (sent) this.logger.log(`📤 Queued AUDIO message for analysis`);
        }
        break;

      case MessageType.IMAGE:
        {
          const sent = await this.queueService.sendToImageQueue(messageId, config.language);
          if (sent) this.logger.log(`📤 Queued IMAGE message for analysis`);
        }
        break;

      case MessageType.STICKER:
        {
          const sent = await this.queueService.sendToImageQueue(messageId, config.language);
          if (sent) this.logger.log(`📤 Queued STICKER message for analysis`);
        }
        break;
    }
  }
}
