import { Module } from '@nestjs/common';
import { DetectionController } from './detection.controller';
import { DetectionService } from './detection.service';
import { DatabaseModule } from '../../database/database.module';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [DatabaseModule, AccountsModule],
  controllers: [DetectionController],
  providers: [DetectionService],
  exports: [DetectionService],
})
export class DetectionModule {}

