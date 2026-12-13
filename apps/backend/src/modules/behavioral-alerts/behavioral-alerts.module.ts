import { Module } from '@nestjs/common';
import { BehavioralAlertsService } from './behavioral-alerts.service';
import { BehavioralAlertsController } from './behavioral-alerts.controller';
import { QueueModule } from '../queue/queue.module';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [QueueModule, AccountsModule],
  controllers: [BehavioralAlertsController],
  providers: [BehavioralAlertsService],
  exports: [BehavioralAlertsService],
})
export class BehavioralAlertsModule {}
