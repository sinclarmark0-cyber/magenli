import { Module, forwardRef } from '@nestjs/common';
import { MessageService } from './message.service';
import { MessageController } from './message.controller';
import { ConversationSummaryService } from './conversation-summary.service';
import { MessageAnalysisSchedulerService } from './message-analysis-scheduler.service';
import { DatabaseModule } from '../../database/database.module';
import { LocalMediaModule } from '../media-storage/local-media.module';
import { AccountsModule } from '../accounts/accounts.module';
import { CacheModule } from '@nestjs/cache-manager';
import { QueueModule } from '../queue/queue.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [
    DatabaseModule,
    LocalMediaModule,
    AccountsModule,
    QueueModule,
    forwardRef(() => WhatsAppModule),
    CacheModule.register({
      ttl: 60000, // 1 minute default TTL
      max: 100, // Maximum number of items in cache
    }),
  ],
  controllers: [MessageController],
  providers: [MessageService, ConversationSummaryService, MessageAnalysisSchedulerService],
  exports: [MessageService],
})
export class MessageModule {}

