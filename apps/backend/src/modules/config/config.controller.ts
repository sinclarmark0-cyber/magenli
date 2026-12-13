import { Controller, Get, Put, Post, Body, UseGuards, BadRequestException } from '@nestjs/common';
import { ConfigService } from './config.service';
import { EmailService } from '../email/email.service';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { CurrentUser } from '../../auth/user.decorator';
import { AccountId } from '../../auth/account-id.decorator';
import { WhatsAppAccountService } from '../accounts/account.service';

@Controller('config')
@UseGuards(JwtAuthGuard)
export class ConfigController {
  constructor(
    private readonly configService: ConfigService,
    private readonly accountService: WhatsAppAccountService,
    private readonly emailService: EmailService,
  ) {}

  @Get()
  async getConfig(@CurrentUser() user: any, @AccountId() accountId: string) {
    // Validate that the user owns this account
    await this.accountService.validateOwnership(user.userId, accountId);
    return this.configService.getConfig(accountId);
  }

  @Put()
  async updateConfig(
    @CurrentUser() user: any,
    @AccountId() accountId: string,
    @Body() data: any,
  ) {
    // Validate that the user owns this account
    await this.accountService.validateOwnership(user.userId, accountId);
    return this.configService.updateConfig(accountId, data);
  }

  @Post('test-email')
  async testEmail(
    @CurrentUser() user: any,
    @AccountId() accountId: string,
  ) {
    await this.accountService.validateOwnership(user.userId, accountId);

    const config = await this.configService.getConfig(accountId);

    if (!config.alertEmail) {
      throw new BadRequestException('Alert email address is not configured');
    }

    await this.emailService.sendTestEmail(accountId, config.alertEmail);

    return { success: true };
  }
}

