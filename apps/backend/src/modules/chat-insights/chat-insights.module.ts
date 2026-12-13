import { Module } from '@nestjs/common';
import { ChatInsightsService } from './chat-insights.service';
import { ChatInsightsController } from './chat-insights.controller';
import { InternalAuthGuard } from '../../common/guards/internal-auth.guard';
import { QueueModule } from '../../modules/queue/queue.module';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [QueueModule, AccountsModule],
  controllers: [ChatInsightsController],
  providers: [ChatInsightsService, InternalAuthGuard],
  exports: [ChatInsightsService, InternalAuthGuard],
})
export class ChatInsightsModule {}
