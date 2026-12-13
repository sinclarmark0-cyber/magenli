import { Controller, Get, Param, Query, UseGuards, Res, Delete, Post, Headers, BadRequestException, HttpCode } from '@nestjs/common';
import { Response } from 'express';
import { MessageService } from './message.service';
import { ConversationSummaryService } from './conversation-summary.service';
import { WhatsAppAccountService } from '../accounts/account.service';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { FlexibleAuthGuard } from '../../auth/flexible-auth.guard';
import { CurrentUser } from '../../auth/user.decorator';

@Controller('messages')
export class MessageController {
  constructor(
    private readonly messageService: MessageService,
    private readonly conversationSummaryService: ConversationSummaryService,
    private readonly accountService: WhatsAppAccountService,
  ) {}

  @Get('statistics')
  @UseGuards(JwtAuthGuard)
  async getStatistics(
    @CurrentUser() user: any,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // If accountId is provided, validate ownership and return account-specific stats
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    return this.messageService.getStatistics(user.userId, accountId);
  }

  @Get(':id/media')
  @UseGuards(FlexibleAuthGuard)
  async getMessageMedia(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Res() res: Response,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // SECURITY: Always require userId for proper multi-tenant isolation
    // Internal services should not bypass tenant isolation
    const userId = user.userId;

    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(userId, accountId);
    }

    const { stream, contentType, contentLength } = await this.messageService.getMessageMedia(userId, id);

    res.set({
      'Content-Type': contentType,
      'Content-Length': contentLength,
    });

    stream.pipe(res);
  }

  @Get('active-chats')
  @UseGuards(JwtAuthGuard)
  async getActiveChats(
    @CurrentUser() user: any,
    @Query('period') period: string = 'week',
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    // Validate period parameter
    const validPeriods = ['day', 'week', 'month'];
    const normalizedPeriod = period.toLowerCase();
    if (!validPeriods.includes(normalizedPeriod)) {
      throw new BadRequestException(`Invalid period. Must be one of: ${validPeriods.join(', ')}`);
    }

    return this.messageService.getActiveChats(user.userId, accountId, normalizedPeriod as 'day' | 'week' | 'month');
  }

  @Get('user-insights')
  @UseGuards(JwtAuthGuard)
  async getUserInsights(
    @CurrentUser() user: any,
    @Headers('x-whatsapp-account-id') accountId?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    // Determine language from Accept-Language header (e.g., 'he', 'en-US', 'he-IL')
    // Default to 'English' if not provided or not recognized
    let language = 'English';
    if (acceptLanguage) {
      const langCode = acceptLanguage.toLowerCase().split(/[-,;]/)[0];
      if (langCode === 'he' || langCode === 'iw') {
        language = 'Hebrew';
      }
    }

    return this.messageService.getUserInsights(user.userId, accountId, language);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  async getMessages(
    @CurrentUser() user: any,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('type') type?: string,
    @Query('search') search?: string,
    @Query('viewMode') viewMode?: string,
    @Query('chatId') chatId?: string,
    @Query('hasDetection') hasDetection?: string,
    @Query('sentiment') sentiment?: string,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    const normalizedSentiment = sentiment?.toLowerCase();
    if (normalizedSentiment && !['positive', 'neutral', 'negative'].includes(normalizedSentiment)) {
      throw new BadRequestException('sentiment must be one of: positive, neutral, negative');
    }

    return this.messageService.getMessages(
      user.userId,
      parseInt(page),
      parseInt(limit),
      type,
      search,
      accountId, // Pass accountId to filter messages by account
      viewMode,
      chatId,
      hasDetection === 'true',
      normalizedSentiment,
    );
  }

  @Get(':chatId/summary')
  @UseGuards(JwtAuthGuard)
  async getConversationSummary(
    @CurrentUser() user: any,
    @Param('chatId') chatId: string,
    @Headers('x-whatsapp-account-id') accountId: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    if (!accountId) {
      throw new BadRequestException('x-whatsapp-account-id header is required');
    }
    await this.accountService.validateOwnership(user.userId, accountId);

    let language: 'en' | 'he' | 'ru' = 'en';
    if (acceptLanguage) {
      const code = acceptLanguage.toLowerCase().split(/[-,;]/)[0];
      if (code === 'he' || code === 'iw') {
        language = 'he';
      } else if (code === 'ru') {
        language = 'ru';
      }
    }

    return this.conversationSummaryService.generateSummary(user.userId, accountId, chatId, language);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async getMessage(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    return this.messageService.getMessageById(user.userId, id);
  }

  @Delete('all')
  @UseGuards(JwtAuthGuard)
  async deleteAllMessages(
    @CurrentUser() user: any,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    return this.messageService.deleteAllMessages(user.userId, accountId);
  }

  @Get('pending-analysis/stale')
  @UseGuards(JwtAuthGuard)
  async getStalePendingAnalysis(
    @CurrentUser() user: any,
    @Headers('x-whatsapp-account-id') accountId?: string,
    @Query('staleMinutes') staleMinutes?: string,
  ) {
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    const minutes = staleMinutes ? parseInt(staleMinutes, 10) : 5;
    return this.messageService.getStalePendingAnalysis(user.userId, accountId, minutes);
  }

  @Post('pending-analysis/retrigger')
  @UseGuards(JwtAuthGuard)
  @HttpCode(202)
  async retriggerStalePendingAnalysis(
    @CurrentUser() user: any,
    @Headers('x-whatsapp-account-id') accountId?: string,
    @Query('staleMinutes') staleMinutes?: string,
  ) {
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    const minutes = staleMinutes ? parseInt(staleMinutes, 10) : 5;
    return this.messageService.retriggerStalePendingAnalysis(user.userId, accountId, minutes);
  }
}

