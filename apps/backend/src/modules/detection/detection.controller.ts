import {
  Controller,
  Get,
  Patch,
  Query,
  Param,
  Body,
  UseGuards,
  Headers,
} from '@nestjs/common';
import { DetectionService } from './detection.service';
import { WhatsAppAccountService } from '../accounts/account.service';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { CurrentUser } from '../../auth/user.decorator';
import { UpdateDetectionFeedbackDto } from './dto/update-detection-feedback.dto';

@Controller('detections')
@UseGuards(JwtAuthGuard)
export class DetectionController {
  constructor(
    private readonly detectionService: DetectionService,
    private readonly accountService: WhatsAppAccountService,
  ) {}

  @Get()
  async getDetections(
    @CurrentUser() user: any,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('category') category?: string,
    @Query('chatId') chatId?: string,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    return this.detectionService.getDetections(
      user.userId,
      parseInt(page),
      parseInt(limit),
      category,
      accountId,
      chatId,
    );
  }

  @Get('chats')
  async getDetectionChats(
    @CurrentUser() user: any,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    return this.detectionService.getDetectionChats(user.userId, accountId);
  }

  @Get('analytics')
  async getAnalytics(
    @CurrentUser() user: any,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    return this.detectionService.getAnalytics(user.userId, accountId);
  }

  @Get(':id')
  async getDetection(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    return this.detectionService.getDetectionById(user.userId, id);
  }

  @Patch(':id/feedback')
  async updateFeedback(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateDetectionFeedbackDto,
    @Headers('x-whatsapp-account-id') accountId?: string,
  ) {
    // Validate account ownership if accountId header is provided
    if (accountId) {
      await this.accountService.validateOwnership(user.userId, accountId);
    }

    return this.detectionService.updateFeedback(user.userId, id, dto.feedback);
  }
}

