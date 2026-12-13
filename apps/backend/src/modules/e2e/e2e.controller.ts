import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { E2eTestGuard } from '../../auth/e2e-test.guard';
import { MessageIngestionService } from '../whatsapp/message-ingestion.service';
import { WhatsAppAccountService } from '../accounts/account.service';
import { SimulateMessageDto } from './dto/simulate-message.dto';
import { AdapterMessage } from '../whatsapp/whatsapp-adapter.types';

/**
 * E2E test endpoints for simulating incoming WhatsApp messages.
 * Protected by E2eTestGuard - only accessible with a valid x-api-key header.
 */
@Controller('e2e')
@UseGuards(E2eTestGuard)
export class E2eController {
  private readonly logger = new Logger(E2eController.name);

  constructor(
    private messageIngestionService: MessageIngestionService,
    private accountService: WhatsAppAccountService,
  ) {}

  /**
   * List active WhatsApp accounts for E2E auto-detection.
   */
  @Get('accounts')
  async getAccounts() {
    return {
      accounts: await this.accountService.listActiveAccounts(),
    };
  }

  /**
   * Simulate an incoming WhatsApp message for an existing account.
   * Does not require a connected WhatsApp client.
   */
  @Post('simulate-message')
  async simulateMessage(@Body() dto: SimulateMessageDto) {
    // Verify target account exists and capture its owner
    const account = await this.accountService.getAccount(dto.accountId);
    if (!account) {
      throw new HttpException('Account not found', HttpStatus.NOT_FOUND);
    }

    const messageId = `e2e-${randomUUID()}`;

    const adapterMessage: AdapterMessage = {
      id: messageId,
      from: dto.from,
      participant: dto.participant,
      timestamp: dto.timestamp ?? Date.now(),
      fromMe: false,
      body: dto.body,
      type: dto.type,
      hasMedia: !!dto.media,
      media: dto.media
        ? {
            data: Buffer.from(dto.media.data, 'base64'),
            mimetype: dto.media.mimetype,
            filename: dto.media.filename,
          }
        : undefined,
      pushName: dto.pushName,
      raw: {},
    };

    this.logger.log(
      `Simulating ${dto.type} message ${messageId} for account ${dto.accountId}`,
    );

    await this.messageIngestionService.simulateMessage(
      adapterMessage,
      dto.accountId,
      account.userId,
      { skipRateLimit: true },
    );

    return {
      success: true,
      messageId,
    };
  }
}
