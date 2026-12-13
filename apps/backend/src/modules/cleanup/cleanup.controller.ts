import { Controller, Post, Get, Query, UseGuards } from '@nestjs/common';
import { CleanupService } from './cleanup.service';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { CurrentUser } from '../../auth/user.decorator';

@Controller('cleanup')
@UseGuards(JwtAuthGuard)
export class CleanupController {
  constructor(private readonly cleanupService: CleanupService) {}

  /**
   * Manually trigger cleanup of old messages for authenticated user only
   * @param user Authenticated user from JWT token
   * @param daysOld Optional query parameter to override retention days
   */
  @Post('manual')
  async manualCleanup(
    @CurrentUser() user: any,
    @Query('daysOld') daysOld?: string,
  ) {
    const days = daysOld ? parseInt(daysOld, 10) : undefined;
    // SECURITY: Always use authenticated user's ID, never accept userId from query params
    return this.cleanupService.manualCleanup(days, user.userId);
  }

  /**
   * Get statistics about messages that would be deleted for authenticated user
   * Uses authenticated user's configured retentionDays from database
   * @param user Authenticated user from JWT token
   */
  @Get('stats')
  async getStats(@CurrentUser() user: any) {
    // SECURITY: Always use authenticated user's ID, never accept userId from query params
    return this.cleanupService.getCleanupStats(user.userId);
  }
}

