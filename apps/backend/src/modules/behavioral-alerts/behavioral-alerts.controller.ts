import {
  Controller,
  Get,
  Patch,
  Post,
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
import { BehavioralAlertsService } from './behavioral-alerts.service';
import { QueueService } from '../queue/queue.service';
import { WhatsAppAccountService } from '../accounts/account.service';

@Controller('behavioral-alerts')
@UseGuards(JwtAuthGuard)
export class BehavioralAlertsController {
  constructor(
    private readonly alertsService: BehavioralAlertsService,
    private readonly queueService: QueueService,
    private readonly accountService: WhatsAppAccountService,
  ) {}

  @Get()
  async getAll(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Query('status') status?: string,
    @Query('pattern') pattern?: string,
    @Query('minSeverity') minSeverity?: string,
  ) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    return this.alertsService.findAllByAccount(accountId, {
      status,
      pattern,
      minSeverity: minSeverity ? parseInt(minSeverity, 10) : undefined,
    });
  }

  @Get('summary')
  async getSummary(@CurrentUser() _user: any, @AccountId() accountId: string) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    return this.alertsService.getSummary(accountId);
  }

  @Get(':id')
  async getOne(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Param('id') id: string,
  ) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    const alert = await this.alertsService.findById(id, accountId);
    if (!alert) {
      throw new NotFoundException('Behavioral alert not found');
    }
    return alert;
  }

  @Patch(':id/status')
  async updateStatus(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
    @Param('id') id: string,
    @Body('status') status: string,
  ) {
    if (!status) {
      throw new BadRequestException('Status is required');
    }

    await this.accountService.validateOwnership(_user.userId, accountId);
    const updated = await this.alertsService.updateStatus(id, accountId, status);
    if (!updated) {
      throw new NotFoundException('Behavioral alert not found');
    }
    return updated;
  }

  @Post('generate')
  async triggerAnalysis(
    @CurrentUser() _user: any,
    @AccountId() accountId: string,
  ) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    const jobId = await this.queueService.sendToBehavioralAnalysisQueue(accountId);
    return { message: 'Behavioral analysis queued', jobId };
  }
}
