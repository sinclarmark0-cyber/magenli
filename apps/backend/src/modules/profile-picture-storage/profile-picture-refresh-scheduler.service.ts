import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { ProfilePictureService } from '../whatsapp/profile-picture.service';
import { WhatsAppAccountService } from '../accounts/account.service';

@Injectable()
export class ProfilePictureRefreshSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(ProfilePictureRefreshSchedulerService.name);

  private readonly refreshIntervalHours: number;
  private readonly batchSize: number;
  private readonly staleHours: number;
  private enabled: boolean;

  constructor(
    private readonly configService: ConfigService,
    private readonly profilePictureService: ProfilePictureService,
    private readonly accountService: WhatsAppAccountService,
  ) {
    this.refreshIntervalHours = parseInt(
      this.configService.get<string>('PROFILE_PICTURE_REFRESH_INTERVAL_HOURS') || '12',
      10,
    );
    this.batchSize = parseInt(
      this.configService.get<string>('PROFILE_PICTURE_REFRESH_BATCH_SIZE') || '50',
      10,
    );
    this.staleHours = parseInt(
      this.configService.get<string>('PROFILE_PICTURE_STALE_HOURS') || '24',
      10,
    );
    this.enabled = this.configService.get<string>('PROFILE_PICTURE_REFRESH_ENABLED') !== 'false';
  }

  onModuleInit() {
    this.logger.log(
      `Profile picture refresh scheduler: interval=${this.refreshIntervalHours}h, batch=${this.batchSize}, staleThreshold=${this.staleHours}h, enabled=${this.enabled}`,
    );
  }

  @Cron('0 */12 * * *') // Every 12 hours at :00
  async handleRefreshCron() {
    if (!this.enabled) return;
    await this.runRefresh();
  }

  /**
   * Run one refresh cycle: refresh stale profile pictures.
   * Note: no age-based deletion — saved pictures are kept as a permanent
   * fallback for when live WhatsApp fetches fail, until the account is deleted.
   */
  async runRefresh(): Promise<{ refreshed: number; failed: number }> {
    let refreshed = 0;
    let failed = 0;

    const candidates = await this.profilePictureService.getRefreshCandidates(this.batchSize, this.staleHours);
    if (candidates.length === 0) {
      this.logger.debug('No profile pictures to refresh');
      return { refreshed, failed };
    }

    this.logger.log(`Refreshing ${candidates.length} profile picture(s)...`);

    for (const { accountId, jid } of candidates) {
      try {
        const account = await this.accountService.getAccount(accountId);
        if (!account) {
          this.logger.warn(`Account ${accountId} not found, skipping refresh for ${jid}`);
          failed++;
          continue;
        }
        const result = await this.profilePictureService.refreshProfilePicture(accountId, account.userId, jid);
        if (result) refreshed++;
        else failed++;
      } catch (e: any) {
        this.logger.warn(`Refresh failed for ${accountId}/${jid}: ${e.message}`);
        failed++;
      }
    }

    this.logger.log(`Profile picture refresh done: ${refreshed} refreshed, ${failed} failed`);

    return { refreshed, failed };
  }
}
