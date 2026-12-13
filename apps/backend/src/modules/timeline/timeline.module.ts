import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { TimelineService } from './timeline.service';
import { TimelineController } from './timeline.controller';
import { TimelineSchedulerService } from './timeline-scheduler.service';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [ScheduleModule.forRoot(), AccountsModule],
  controllers: [TimelineController],
  providers: [TimelineService, TimelineSchedulerService],
  exports: [TimelineService],
})
export class TimelineModule {}
