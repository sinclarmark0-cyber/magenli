import {
  Body,
  Controller,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InternalApiGuard } from '../../auth/internal-api.guard';
import { EmailService, RawEmailPayload } from './email.service';

@Controller('email')
@UseGuards(InternalApiGuard)
export class EmailController {
  constructor(private readonly emailService: EmailService) {}

  @Post('send')
  async send(@Body() body: RawEmailPayload): Promise<{ sent: boolean }> {
    const sent = await this.emailService.sendRawEmail(body);
    return { sent };
  }
}
