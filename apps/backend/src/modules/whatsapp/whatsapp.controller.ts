import { Controller, Get, Post, Body, Res, HttpStatus, HttpException, UseGuards, Headers, Logger, Param, Query } from '@nestjs/common';
import { WhatsAppManagerService } from './whatsapp-manager.service';
import { MessageService } from '../message/message.service';
import { WhatsAppAccountService } from '../accounts/account.service';
import { ProfilePictureService } from './profile-picture.service';
import { ChannelCacheService } from './channel-cache.service';
import { PrismaService } from '../../database/prisma.service';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { InternalApiGuard } from '../../auth/internal-api.guard';
import { FlexibleAuthGuard } from '../../auth/flexible-auth.guard';
import { CurrentUser } from '../../auth/user.decorator';
import { SendMessageDto } from './dto/whatsapp.dto';
import * as QRCode from 'qrcode';

@Controller('whatsapp')
export class WhatsAppController {
  private readonly logger = new Logger(WhatsAppController.name);

  constructor(
    private whatsappManagerService: WhatsAppManagerService,
    private messageService: MessageService,
    private accountService: WhatsAppAccountService,
    private profilePictureService: ProfilePictureService,
    private channelCacheService: ChannelCacheService,
    private prisma: PrismaService,
  ) {}

  /**
   * Get all accounts with their connection status
   */
  @Get('accounts')
  @UseGuards(JwtAuthGuard)
  async getAccountsWithStatus(@CurrentUser() user: any) {
    const accounts = await this.accountService.getAccountsForUser(user.userId);

    // Fetch profile pictures for all accounts
    const accountsWithPictures = await Promise.all(
      accounts.map(async (account) => {
        let profilePictureUrl: string | null = null;

        // Only fetch profile picture if account has a phone number
        if (account.phoneNumber) {
          // Construct the account's own JID (format: phoneNumber@s.whatsapp.net)
          const accountJid = `${account.phoneNumber}@s.whatsapp.net`;

          // Query specifically for the account's own profile picture
          const profilePicture = await this.prisma.profilePicture.findUnique({
            where: {
              accountId_jid: {
                accountId: account.id,
                jid: accountJid,
              },
            },
          });

          if (profilePicture) {
            profilePictureUrl = `/api/whatsapp/profile-picture/${encodeURIComponent(accountJid)}?accountId=${account.id}`;
          }
        }

        return {
          ...account,
          isConnected: this.whatsappManagerService.isAccountClientReady(account.id),
          hasQrCode: !!this.whatsappManagerService.getAccountQrCode(account.id),
          profilePictureUrl,
        };
      })
    );

    return accountsWithPictures;
  }

  /**
   * Get account status by accountId
   */
  @Get('accounts/:accountId/status')
  @UseGuards(JwtAuthGuard)
  async getStatus(@CurrentUser() user: any, @Param('accountId') accountId: string) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    return {
      ready: this.whatsappManagerService.isAccountClientReady(accountId),
      hasQrCode: !!this.whatsappManagerService.getAccountQrCode(accountId),
      clientExists: this.whatsappManagerService.hasClient(accountId),
    };
  }

  /**
   * Initialize WhatsApp client for an account
   */
  @Post('accounts/:accountId/initialize')
  @UseGuards(JwtAuthGuard)
  async initializeClient(@CurrentUser() user: any, @Param('accountId') accountId: string) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    const client = await this.whatsappManagerService.getClientForAccount(accountId, user.userId);

    if (!client) {
      throw new HttpException(
        'Failed to initialize WhatsApp client',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return {
      success: true,
      message: 'WhatsApp client initialization started. Please wait for QR code.',
    };
  }

  /**
   * Get QR code for account authentication (SVG format)
   */
  @Get('accounts/:accountId/qr')
  @UseGuards(JwtAuthGuard)
  async getQrCode(@CurrentUser() user: any, @Param('accountId') accountId: string, @Res() res: any) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    // Initialize client if not already started
    await this.whatsappManagerService.getClientForAccount(accountId, user.userId);

    const qrCode = this.whatsappManagerService.getAccountQrCode(accountId);

    if (!qrCode) {
      if (this.whatsappManagerService.isAccountClientReady(accountId)) {
        throw new HttpException(
          'WhatsApp is already authenticated. No QR code available.',
          HttpStatus.GONE,
        );
      }
      throw new HttpException(
        'QR code not available yet. Please wait for WhatsApp client to initialize.',
        HttpStatus.NOT_FOUND,
      );
    }

    try {
      // Generate QR code as SVG
      const qrCodeSvg = await QRCode.toString(qrCode, {
        type: 'svg',
        width: 400,
        margin: 2,
      });

      res.setHeader('Content-Type', 'image/svg+xml');
      res.send(qrCodeSvg);
    } catch (error) {
      throw new HttpException(
        'Failed to generate QR code image',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Get QR code for account authentication (PNG format)
   */
  @Get('accounts/:accountId/qr/png')
  @UseGuards(JwtAuthGuard)
  async getQrCodePng(@CurrentUser() user: any, @Param('accountId') accountId: string, @Res() res: any) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    // Initialize client if not already started
    await this.whatsappManagerService.getClientForAccount(accountId, user.userId);

    const qrCode = this.whatsappManagerService.getAccountQrCode(accountId);

    if (!qrCode) {
      if (this.whatsappManagerService.isAccountClientReady(accountId)) {
        throw new HttpException(
          'WhatsApp is already authenticated. No QR code available.',
          HttpStatus.GONE,
        );
      }
      throw new HttpException(
        'QR code not available yet. Please wait for WhatsApp client to initialize.',
        HttpStatus.NOT_FOUND,
      );
    }

    try {
      // Generate QR code as PNG buffer
      const qrCodeBuffer = await QRCode.toBuffer(qrCode, {
        width: 400,
        margin: 2,
      });

      res.setHeader('Content-Type', 'image/png');
      res.send(qrCodeBuffer);
    } catch (error) {
      throw new HttpException(
        'Failed to generate QR code image',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Send message via WhatsApp account
   */
  @Post('send-message')
  @UseGuards(FlexibleAuthGuard)
  async sendMessage(@CurrentUser() user: any, @Body() dto: SendMessageDto) {
    // SECURITY NOTE: Internal services can specify accountId to act on behalf of users
    // This is required for worker services but creates privilege escalation risk
    // if INTERNAL_API_KEY is compromised. Always validate internal requests.
    if (!dto.accountId) {
      throw new HttpException('accountId is required', HttpStatus.BAD_REQUEST);
    }

    // Audit log for internal service calls
    if (user.type === 'internal') {
      this.logger.log(`Internal service sending message for account ${dto.accountId}`);
    } else {
      // Validate ownership for user requests
      await this.accountService.validateOwnership(user.userId, dto.accountId);
    }

    if (!this.whatsappManagerService.isAccountClientReady(dto.accountId)) {
      throw new HttpException(
        'WhatsApp client is not ready. Please authenticate first.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    try {
      await this.whatsappManagerService.sendMessage(dto.accountId, dto.chatId, dto.content);
      return {
        success: true,
        message: 'Message sent successfully',
      };
    } catch (error) {
      throw new HttpException(
        `Failed to send message: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Internal endpoint for worker to delete messages
   */
  @Post('internal/delete-message')
  async deleteMessageInternal(
    @Headers('x-internal-api-key') apiKey: string,
    @Body() dto: { accountId: string; messageId: string },
  ) {
    // Verify internal API key
    const validApiKey = process.env.INTERNAL_API_KEY;
    if (!apiKey || apiKey !== validApiKey) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    if (!dto?.accountId || dto.accountId.trim() === '') {
      throw new HttpException('accountId is required', HttpStatus.BAD_REQUEST);
    }
    if (!dto?.messageId || dto.messageId.trim() === '') {
      throw new HttpException('messageId is required', HttpStatus.BAD_REQUEST);
    }

    if (!this.whatsappManagerService.isAccountClientReady(dto.accountId)) {
      throw new HttpException(
        'WhatsApp client is not ready for this account.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    try {
      // Look up the message in the database to get the context needed for Baileys delete
      // The messageId from the worker is the whatsappMessageId stored in the Message table
      const message = await this.messageService.getMessageByWhatsAppIdForAccount(dto.accountId, dto.messageId);

      if (!message) {
        throw new HttpException(
          `Message ${dto.messageId} not found for account ${dto.accountId}`,
          HttpStatus.NOT_FOUND,
        );
      }

      // Extract the original Baileys message ID from the composite whatsappMessageId
      // Format is: {chatId}:{messageId}
      const parts = message.whatsappMessageId.split(':');
      const originalMessageId = parts.length > 1 ? parts[parts.length - 1] : message.whatsappMessageId;

      const result = await this.whatsappManagerService.deleteMessageWithContext(
        dto.accountId,
        message.chatId,
        originalMessageId,
        message.timestamp.getTime(),
        false, // fromMe - these are incoming messages we're deleting for ourselves
      );

      return {
        success: true,
        message: 'Message deleted successfully',
        ...result,
      };
    } catch (error: any) {
      throw new HttpException(
        `Failed to delete message: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Internal endpoint for deleting sent messages (e.g., notification alerts)
   * Unlike delete-message, this doesn't require database lookup - all context is provided
   */
  @Post('internal/delete-sent-message')
  async deleteSentMessageInternal(
    @Headers('x-internal-api-key') apiKey: string,
    @Body() dto: { accountId: string; chatId: string; messageId: string; messageTimestamp: number },
  ) {
    // Verify internal API key
    const validApiKey = process.env.INTERNAL_API_KEY;
    if (!apiKey || apiKey !== validApiKey) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    if (!this.whatsappManagerService.isAccountClientReady(dto.accountId)) {
      throw new HttpException(
        'WhatsApp client is not ready for this account.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    try {
      // Delete the sent message using the provided context
      // For sent messages, fromMe is always true
      // Note: dto.messageTimestamp is in seconds (from Baileys), but deleteMessageWithContext
      // expects milliseconds (to match DB timestamps), so we multiply by 1000
      const result = await this.whatsappManagerService.deleteMessageWithContext(
        dto.accountId,
        dto.chatId,
        dto.messageId,
        dto.messageTimestamp * 1000,  // Convert seconds to milliseconds
        true, // fromMe - these are outgoing messages we sent
      );

      return {
        success: true,
        message: 'Sent message deleted successfully',
        ...result,
      };
    } catch (error: any) {
      throw new HttpException(
        `Failed to delete sent message: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Internal endpoint for worker to send alerts
   * Simple API key check without guards - for service-to-service communication only
   */
  @Post('internal/send-alert')
  async sendAlertInternal(
    @Headers('x-internal-api-key') apiKey: string,
    @Body() dto: SendMessageDto,
  ): Promise<{
    success: boolean;
    message: string;
    messageId?: string;
    messageTimestamp?: number;
    chatId?: string;
  }> {
    // Simple API key check
    const expectedApiKey = process.env.INTERNAL_API_KEY;

    if (!expectedApiKey) {
      throw new HttpException(
        'Internal API key not configured on server',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    if (!apiKey || apiKey !== expectedApiKey) {
      throw new HttpException(
        'Invalid or missing internal API key',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (!dto.accountId) {
      throw new HttpException(
        'accountId is required for internal alert endpoint',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!this.whatsappManagerService.isAccountClientReady(dto.accountId)) {
      throw new HttpException(
        'WhatsApp client is not ready. Please authenticate first.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    try {
      const result = await this.whatsappManagerService.sendMessage(dto.accountId, dto.chatId, dto.content);
      return {
        success: true,
        message: 'Alert sent successfully',
        messageId: result?.key?.id,
        messageTimestamp: result?.messageTimestamp ? Number(result.messageTimestamp) : undefined,
        chatId: dto.chatId,
      };
    } catch (error) {
      throw new HttpException(
        `Failed to send alert: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Get all subscribed channels for an account
   */
  @Get('accounts/:accountId/channels')
  @UseGuards(JwtAuthGuard)
  async getChannels(@CurrentUser() user: any, @Param('accountId') accountId: string) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    try {
      const channels = await this.channelCacheService.getChannelsForAccount(accountId);
      return channels;
    } catch (error) {
      throw new HttpException(
        `Failed to fetch channels: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Refresh channels by syncing from the in-memory store
   */
  @Post('accounts/:accountId/channels/refresh')
  @UseGuards(JwtAuthGuard)
  async refreshChannels(@CurrentUser() user: any, @Param('accountId') accountId: string) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    try {
      const count = await this.whatsappManagerService.refreshChannels(accountId);
      const channels = await this.channelCacheService.getChannelsForAccount(accountId);
      return { 
        success: true, 
        syncedCount: count,
        channels 
      };
    } catch (error) {
      throw new HttpException(
        `Failed to refresh channels: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Unfollow a channel
   */
  @Post('accounts/:accountId/channels/:jid/unfollow')
  @UseGuards(JwtAuthGuard)
  async unfollowChannel(
    @CurrentUser() user: any,
    @Param('accountId') accountId: string,
    @Param('jid') jid: string,
  ) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    const decodedJid = decodeURIComponent(jid);

    try {
      const result = await this.whatsappManagerService.unfollowChannel(accountId, decodedJid);
      return result;
    } catch (error) {
      throw new HttpException(
        `Failed to unfollow channel: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Disconnect WhatsApp account
   */
  @Post('accounts/:accountId/disconnect')
  @UseGuards(JwtAuthGuard)
  async disconnect(@CurrentUser() user: any, @Param('accountId') accountId: string) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    try {
      // Disconnect the account's WhatsApp session.
      // The disconnect alert email is sent by WhatsAppDisconnectAlertService
      // via the 'disconnected' event (reason 'loggedOut'), so no email is sent here.
      return await this.whatsappManagerService.disconnectAccount(accountId);
    } catch (error) {
      throw new HttpException(
        `Failed to disconnect: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Regenerate QR code for an account by clearing stale auth and reinitializing
   */
  @Post('accounts/:accountId/regenerate-qr')
  @UseGuards(JwtAuthGuard)
  async regenerateQr(@CurrentUser() user: any, @Param('accountId') accountId: string) {
    await this.accountService.validateOwnership(user.userId, accountId);

    await this.whatsappManagerService.forceCleanupAndReset(accountId);

    const client = await this.whatsappManagerService.getClientForAccount(accountId, user.userId);

    if (!client) {
      throw new HttpException(
        'Failed to initialize WhatsApp client',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return {
      success: true,
      message: 'WhatsApp session reset. Please scan the new QR code.',
    };
  }

  /**
   * Test disconnect alert for an account
   */
  @Post('accounts/:accountId/test-disconnect-alert')
  @UseGuards(JwtAuthGuard)
  async testDisconnectAlert(@CurrentUser() user: any, @Param('accountId') accountId: string) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);

    try {
      // This endpoint simulates a non-LOGOUT disconnect to test the email alert
      // In production, this would happen due to network issues, session timeout, etc.
      await this.whatsappManagerService.simulateDisconnect(accountId);

      return {
        success: true,
        message: 'Simulated disconnect. If still disconnected after 2 minutes, you will receive an email alert.',
      };
    } catch (error) {
      throw new HttpException(
        `Failed to test disconnect alert: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Get profile picture for a WhatsApp contact or group.
   * Query: accountId (required), refresh=background (trigger async refresh), version=N (304 if match), force=true (bypass negative cache).
   * Response: Cache-Control, ETag, X-Profile-Picture-Version.
   */
  @Get('profile-picture/:jid')
  @UseGuards(JwtAuthGuard)
  async getProfilePicture(
    @CurrentUser() user: any,
    @Param('jid') jid: string,
    @Query('accountId') accountId: string,
    @Query('refresh') refresh: string | undefined,
    @Query('version') clientVersion: string | undefined,
    @Query('force') force: string | undefined,
    @Res() res: any,
  ) {
    if (!accountId) {
      throw new HttpException('accountId query parameter is required', HttpStatus.BAD_REQUEST);
    }

    await this.accountService.validateOwnership(user.userId, accountId);

    const decodedJid = decodeURIComponent(jid);

    try {
      // If force=true, clear negative cache for this JID
      if (force === 'true') {
        this.profilePictureService.clearNegativeCache(accountId, decodedJid);
      }

      // If client sent version, try to return 304 Not Modified when unchanged
      if (clientVersion !== undefined && clientVersion !== '') {
        const parsed = parseInt(clientVersion, 10);
        if (!Number.isNaN(parsed)) {
          const record = await this.profilePictureService.getProfilePictureWithVersion(
            accountId,
            user.userId,
            decodedJid,
          );
          if (record && record.version === parsed) {
            res.status(HttpStatus.NOT_MODIFIED);
            res.setHeader('Cache-Control', 'private, no-store');
            res.setHeader('ETag', `"v${record.version}"`);
            res.setHeader('X-Profile-Picture-Version', String(record.version));
            return res.end();
          }
        }
      }

      // Optional: trigger background refresh and return current
      if (refresh === 'background') {
        this.profilePictureService.refreshProfilePicture(accountId, user.userId, decodedJid).catch((err) => {
          this.logger.warn(`Background profile picture refresh failed for ${decodedJid}: ${err.message}`);
        });
      }

      const result = await this.profilePictureService.getProfilePictureWithVersion(
        accountId,
        user.userId,
        decodedJid,
      );

      if (!result) {
        throw new HttpException('Profile picture not available', HttpStatus.NOT_FOUND);
      }

      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('ETag', `"v${result.version}"`);
      res.setHeader('X-Profile-Picture-Version', String(result.version));
      res.send(result.data);
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(
        `Failed to fetch profile picture: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Get profile picture metadata (no image binary). For stale checks and UI.
   */
  @Get('profile-picture/:jid/status')
  @UseGuards(JwtAuthGuard)
  async getProfilePictureStatus(
    @CurrentUser() user: any,
    @Param('jid') jid: string,
    @Query('accountId') accountId: string,
    @Query('staleHours') staleHours: string | undefined,
  ) {
    if (!accountId) {
      throw new HttpException('accountId query parameter is required', HttpStatus.BAD_REQUEST);
    }

    await this.accountService.validateOwnership(user.userId, accountId);

    const decodedJid = decodeURIComponent(jid);
    const staleThresholdHours = parseInt(staleHours || '24', 10) || 24;

    return this.profilePictureService.getProfilePictureStatus(
      accountId,
      user.userId,
      decodedJid,
      staleThresholdHours,
    );
  }

  /**
   * Batch refresh profile pictures for multiple JIDs.
   * Body: { jids: string[], accountId: string }.
   */
  @Post('profile-picture/refresh')
  @UseGuards(JwtAuthGuard)
  async refreshProfilePictures(
    @CurrentUser() user: any,
    @Body() body: { jids?: string[]; accountId?: string },
  ) {
    const accountId = body?.accountId;
    const jids = body?.jids;

    if (!accountId || !Array.isArray(jids)) {
      throw new HttpException('accountId and jids (array) are required', HttpStatus.BAD_REQUEST);
    }

    await this.accountService.validateOwnership(user.userId, accountId);

    const decodedJids = jids.map((j) => decodeURIComponent(j)).filter(Boolean);
    if (decodedJids.length === 0) {
      return { refreshed: 0, failed: 0 };
    }

    const { refreshed, failed } = await this.profilePictureService.refreshStalePictures(
      accountId,
      user.userId,
      decodedJids,
    );

    return { refreshed, failed };
  }
}

