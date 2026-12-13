import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/user.decorator';
import { AccountId } from '../../auth/account-id.decorator';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { TimelineService } from './timeline.service';
import { WhatsAppAccountService } from '../accounts/account.service';

type RangeType = '7d' | '30d' | '90d' | 'all';

@Controller('timeline')
@UseGuards(JwtAuthGuard)
export class TimelineController {
  constructor(
    private readonly timelineService: TimelineService,
    private readonly accountService: WhatsAppAccountService,
  ) {}

  /**
   * Get timeline data for a specific chat
   */
  @Get(':chatId')
  async getTimelineData(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Param('chatId') chatId: string,
    @Query('range') range?: string,
  ) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    const validRange = this.validateRange(range);
    return this.timelineService.getTimelineData(accountId, chatId, validRange);
  }

  /**
   * Get risk progression chart data for a specific chat
   */
  @Get(':chatId/risk-progression')
  async getRiskProgression(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Param('chatId') chatId: string,
    @Query('range') range?: string,
  ) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    const validRange = this.validateRange(range);
    return this.timelineService.getRiskProgression(accountId, chatId, validRange);
  }

  /**
   * Get anomalies for a specific chat
   */
  @Get(':chatId/anomalies')
  async getChatAnomalies(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Param('chatId') chatId: string,
  ) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    return this.timelineService.getAnomalies(accountId, chatId);
  }

  /**
   * Get all anomalies for the account
   */
  @Get('anomalies/all')
  async getAllAnomalies(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
  ) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    return this.timelineService.getAnomalies(accountId);
  }

  /**
   * Compare multiple contacts
   */
  @Post('compare')
  async compareContacts(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Body('chatIds') chatIds: string[],
  ) {
    if (!chatIds || !Array.isArray(chatIds) || chatIds.length === 0) {
      throw new BadRequestException('chatIds array is required');
    }
    if (chatIds.length > 4) {
      throw new BadRequestException('Maximum 4 contacts can be compared');
    }
    await this.accountService.validateOwnership(_user.userId, accountId);
    return this.timelineService.compareContacts(accountId, chatIds);
  }

  /**
   * Get top risk contacts (for dashboard widget)
   */
  @Get('top-risk/contacts')
  async getTopRiskContacts(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? parseInt(limit, 10) : 5;
    if (isNaN(parsedLimit) || parsedLimit < 1 || parsedLimit > 10) {
      throw new BadRequestException('Limit must be between 1 and 10');
    }
    await this.accountService.validateOwnership(_user.userId, accountId);
    return this.timelineService.getTopRiskContacts(accountId, parsedLimit);
  }

  /**
   * Update anomaly status
   */
  @Patch('anomalies/:id/status')
  async updateAnomalyStatus(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Param('id') id: string,
    @Body('status') status: string,
  ) {
    if (!status || !['active', 'acknowledged'].includes(status)) {
      throw new BadRequestException(
        'Status must be one of: active, acknowledged',
      );
    }

    await this.accountService.validateOwnership(_user.userId, accountId);

    const updated = await this.timelineService.updateAnomalyStatus(
      id,
      accountId,
      status as 'active' | 'acknowledged',
    );

    if (!updated) {
      throw new NotFoundException('Anomaly not found');
    }

    return updated;
  }

  /**
   * Manually trigger snapshot generation
   */
  @Post('snapshots/refresh')
  async refreshSnapshots(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
  ) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    const result = await this.timelineService.generateSnapshots(accountId);
    return {
      message: 'Snapshot generation completed',
      ...result,
    };
  }

  /**
   * Helper: Validate and parse range parameter
   */
  private validateRange(range?: string): RangeType {
    if (!range) return '30d';
    if (['7d', '30d', '90d', 'all'].includes(range)) {
      return range as RangeType;
    }
    return '30d';
  }
}
