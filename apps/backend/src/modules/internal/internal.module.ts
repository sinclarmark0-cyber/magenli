import { Module } from '@nestjs/common';
import { InternalMediaController } from './internal-media.controller';
import { LocalMediaModule } from '../media-storage/local-media.module';

@Module({
  imports: [LocalMediaModule],
  controllers: [InternalMediaController],
})
export class InternalModule {}
