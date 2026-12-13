import { Module } from '@nestjs/common';
import { QueueService } from './queue.service';
import { SqliteQueueService } from './sqlite-queue.service';

@Module({
  providers: [SqliteQueueService, QueueService],
  exports: [QueueService, SqliteQueueService],
})
export class QueueModule {}







