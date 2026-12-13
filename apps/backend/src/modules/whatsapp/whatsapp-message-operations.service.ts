import { Injectable, Logger } from '@nestjs/common';
import {
  WASocket,
  WAMessage,
  downloadMediaMessage,
  getContentType,
} from 'baileys';
import { UserClient, WHATSAPP_CONSTANTS } from './whatsapp-client.types';
import { AdapterMessage, AdapterMedia } from './whatsapp-adapter.types';

/**
 * Handles WhatsApp message operations: send, delete, forward, media
 * Extracted from WhatsAppManagerService to follow single responsibility principle
 */
@Injectable()
export class WhatsAppMessageOperationsService {
  private readonly logger = new Logger(WhatsAppMessageOperationsService.name);

  /**
   * Normalize WhatsApp JIDs for Baileys.
   *
   * We accept legacy-looking IDs like `123@c.us` from configs/UI, but Baileys
   * is more reliable with canonical individual JIDs: `123@s.whatsapp.net`.
   */
  private normalizeChatId(chatId: string): string {
    const trimmed = chatId?.trim?.() ?? chatId;
    if (typeof trimmed === 'string' && trimmed.endsWith('@c.us')) {
      return trimmed.replace('@c.us', '@s.whatsapp.net');
    }
    return trimmed;
  }

  /**
   * Send text message
   */
  async sendMessage(
    accountId: string,
    chatId: string,
    content: string,
    userClient: UserClient,
    trackBotSentMessage: (messageId: string) => void,
  ): Promise<any> {
    if (!userClient.socket) {
      throw new Error('WhatsApp client socket is not available');
    }

    try {
      const normalizedChatId = this.normalizeChatId(chatId);
      const result = await userClient.socket.sendMessage(normalizedChatId, { text: content });
      trackBotSentMessage(result?.key?.id || '');
      this.logger.debug(`Message sent for account ${accountId} to ${normalizedChatId}`);
      userClient.reconnectAttempts = 0;
      return result;
    } catch (error: any) {
      this.logger.error(`Failed to send message for account ${accountId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Send media message (video, image, audio, document)
   */
  async sendMedia(
    accountId: string,
    chatId: string,
    media: Buffer,
    mimetype: string,
    caption?: string,
    filename?: string,
    userClient?: UserClient,
    trackBotSentMessage?: (messageId: string) => void,
  ): Promise<any> {
    if (!userClient?.socket) {
      throw new Error('WhatsApp client socket is not available');
    }

    try {
      const normalizedChatId = this.normalizeChatId(chatId);
      let messageContent: any;

      if (mimetype.startsWith('video/')) {
        messageContent = { video: media, caption, mimetype };
      } else if (mimetype.startsWith('image/')) {
        messageContent = { image: media, caption, mimetype };
      } else if (mimetype.startsWith('audio/')) {
        messageContent = { audio: media, mimetype, ptt: mimetype.includes('ogg') };
      } else {
        messageContent = { document: media, mimetype, fileName: filename || 'file' };
      }

      const result = await userClient.socket.sendMessage(normalizedChatId, messageContent);
      trackBotSentMessage?.(result?.key?.id || '');
      this.logger.debug(`Media sent for account ${accountId} to ${normalizedChatId}`);
      return result;
    } catch (error: any) {
      this.logger.error(`Failed to send media for account ${accountId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Delete message for a user with full context
   */
  async deleteMessageWithContext(
    accountId: string,
    chatId: string,
    messageId: string,
    timestamp: number,
    fromMe: boolean,
    userClient: UserClient,
  ): Promise<{ success: boolean; messageId: string }> {
    if (!userClient.socket) {
      throw new Error('WhatsApp client socket is not available');
    }

    try {
      const normalizedChatId = this.normalizeChatId(chatId);
      await userClient.socket.chatModify(
        {
          deleteForMe: {
            deleteMedia: true,
            key: {
              remoteJid: normalizedChatId,
              fromMe,
              id: messageId,
            },
            timestamp: Math.floor(timestamp / 1000),
          },
        },
        normalizedChatId,
      );

      this.logger.debug(`Message ${messageId} deleted for account ${accountId}`);
      userClient.reconnectAttempts = 0;
      return { success: true, messageId };
    } catch (error: any) {
      this.logger.error(`Failed to delete message ${messageId} for account ${accountId}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Check if error indicates disconnection (for caller to handle reconnection)
   */
  isDisconnectionError(error: Error): boolean {
    return (
      error.message?.includes('disconnected') ||
      error.message?.includes('not ready') ||
      error.message?.includes('Session closed')
    );
  }

  /**
   * Convert Baileys WAMessage to AdapterMessage
   */
  async convertToAdapterMessage(
    accountId: string,
    userId: string,
    msg: WAMessage,
    socket: WASocket,
  ): Promise<AdapterMessage> {
    const messageContent = msg.message;
    const contentType = messageContent ? getContentType(messageContent) : undefined;

    let type: AdapterMessage['type'] = 'unknown';
    let body: string | undefined;
    let hasMedia = false;
    let media: AdapterMedia | undefined;

    if (contentType) {
      switch (contentType) {
        case 'conversation':
          type = 'text';
          body = messageContent?.conversation || '';
          break;
        case 'extendedTextMessage':
          type = 'text';
          body = messageContent?.extendedTextMessage?.text || '';
          break;
        case 'imageMessage':
          type = 'image';
          hasMedia = true;
          body = messageContent?.imageMessage?.caption || '';
          break;
        case 'audioMessage':
          type = messageContent?.audioMessage?.ptt ? 'ptt' : 'audio';
          hasMedia = true;
          break;
        case 'videoMessage':
          type = 'video';
          hasMedia = true;
          body = messageContent?.videoMessage?.caption || '';
          break;
        case 'pollCreationMessage':
        case 'pollCreationMessageV3':
          type = 'poll';
          body =
            messageContent?.pollCreationMessage?.name ||
            messageContent?.pollCreationMessageV3?.name ||
            '';
          break;
        case 'documentMessage':
          type = 'document';
          hasMedia = true;
          break;
        case 'stickerMessage':
          type = 'sticker';
          hasMedia = true;
          break;
        default:
          type = 'unknown';
      }
    }

    // Download media if present
    if (hasMedia && messageContent) {
      try {
        const buffer = await downloadMediaMessage(
          msg,
          'buffer',
          {},
          {
            logger: undefined,
            reuploadRequest: socket.updateMediaMessage,
          },
        );

        const mediaMsg = (messageContent as any)[contentType!];
        media = {
          data: buffer as Buffer,
          mimetype: mediaMsg?.mimetype || 'application/octet-stream',
          filename: mediaMsg?.fileName,
        };
      } catch (error: any) {
        this.logger.warn(`Failed to download media for message ${msg.key.id}: ${error.message}`);
      }
    }

    return {
      id: msg.key.id || '',
      from: msg.key.remoteJid || '',
      participant: msg.key.participant,
      timestamp:
        typeof msg.messageTimestamp === 'number'
          ? msg.messageTimestamp * 1000
          : Number(msg.messageTimestamp) * 1000,
      fromMe: msg.key.fromMe || false,
      body,
      hasMedia,
      media,
      type,
      pushName: msg.pushName,
      raw: msg,
    };
  }

  /**
   * Track a bot-sent message for a user (with memory management)
   */
  trackBotSentMessage(userClient: UserClient, messageId: string): void {
    if (!messageId) return;

    // Prevent memory leak
    if (userClient.botSentMessageIds.size >= WHATSAPP_CONSTANTS.MAX_TRACKED_MESSAGES) {
      const idsArray = Array.from(userClient.botSentMessageIds);
      const toKeep = idsArray.slice(Math.floor(idsArray.length / 2));
      userClient.botSentMessageIds = new Set(toKeep);
    }

    userClient.botSentMessageIds.add(messageId);
  }

  /**
   * Check if a message was sent by the bot
   */
  isBotSentMessage(userClient: UserClient | undefined, messageId: string): boolean {
    return userClient?.botSentMessageIds.has(messageId) || false;
  }

  /**
   * Fetch profile picture URL for a contact or group.
   * Each Baileys call is wrapped in a timeout so a slow/unresponsive socket
   * cannot block message ingestion or the profile-picture API indefinitely.
   * @param jid - WhatsApp JID (e.g., "1234567890@s.whatsapp.net" or "123456789@g.us")
   * @param socket - Active WhatsApp socket
   * @returns Profile picture URL or null if not available
   */
  async fetchProfilePictureUrl(jid: string, socket: WASocket): Promise<string | null> {
    if (!jid || !socket) {
      return null;
    }

    // LIDs are anonymous WhatsApp identifiers. Baileys cannot fetch profile
    // pictures for raw LIDs, and the call hangs until the 5-second timeout,
    // so return "no picture" immediately.
    if (jid.endsWith('@lid')) {
      this.logger.debug(`Skipping profile picture fetch for LID ${jid}`);
      return null;
    }

    // High-res ('image') profile-picture IQs frequently hang for individual
    // contacts (likely when the required privacy/tctoken is stale or missing),
    // while the thumbnail ('preview') IQ still returns. Use a short timeout for
    // the high-res attempt so we can fall back to preview quickly.
    const HIGH_RES_TIMEOUT_MS = 2000;
    const PREVIEW_TIMEOUT_MS = 5000;
    const withTimeout = <T>(promise: Promise<T>, label: string, ms: number): Promise<T> => {
      return Promise.race([
        promise,
        new Promise<T>((_, reject) =>
          setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
        ),
      ]);
    };

    const isPermanentError = (error: any): boolean =>
      error?.message?.includes('not-authorized') || error?.message?.includes('item-not-found');

    try {
      // Normalize JID
      const normalizedJid = this.normalizeChatId(jid);

      // Try high-res first, then fall back to preview (thumbnail).
      // Fall back on *any* high-res failure (including timeouts), not only on
      // the permanent not-authorized/item-not-found errors.
      let profilePicUrl: string | undefined;

      try {
        profilePicUrl = await withTimeout(
          socket.profilePictureUrl(normalizedJid, 'image'),
          `profilePictureUrl(${normalizedJid}, image)`,
          HIGH_RES_TIMEOUT_MS,
        );
      } catch (highResError: any) {
        this.logger.debug(
          `High-res profile picture failed for ${normalizedJid} (${highResError.message}), trying preview...`,
        );
        try {
          profilePicUrl = await withTimeout(
            socket.profilePictureUrl(normalizedJid, 'preview'),
            `profilePictureUrl(${normalizedJid}, preview)`,
            PREVIEW_TIMEOUT_MS,
          );
        } catch (previewError: any) {
          // If the preview attempt also failed permanently, report "no picture".
          if (isPermanentError(previewError)) {
            return null;
          }
          // Otherwise rethrow the transient error so callers avoid negative caching.
          throw previewError;
        }
      }

      if (profilePicUrl) {
        this.logger.debug(`Fetched profile picture for ${normalizedJid}`);
        return profilePicUrl;
      }

      return null;
    } catch (error: any) {
      // Profile picture not available is not an error - many contacts don't have one
      if (error.message?.includes('not-authorized') || error.message?.includes('item-not-found')) {
        this.logger.debug(`No profile picture available for ${jid}`);
        return null;
      }
      // Transient errors (Connection Closed, timeout, etc.) - rethrow so callers
      // can distinguish from "no picture available" and avoid negative caching
      this.logger.warn(`Failed to fetch profile picture for ${jid}: ${error.message}`);
      throw error;
    }
  }
}
