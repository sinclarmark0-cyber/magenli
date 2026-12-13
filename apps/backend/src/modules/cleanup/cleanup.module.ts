import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CleanupService } from './cleanup.service';
import { CleanupController } from './cleanup.controller';
import { DatabaseModule } from '../../database/database.module';
import { LocalMediaModule } from '../media-storage/local-media.module';
import { ConfigModule } from '../config/config.module';

@Module({
  imports: [
    ScheduleModule.forRoot(), // Enable scheduling
    DatabaseModule,
    LocalMediaModule, // For deleting media files
    ConfigModule, // For accessing user retention settings
  ],
  controllers: [CleanupController],
  providers: [CleanupService],
  exports: [CleanupService],
})
export class CleanupModule {}

