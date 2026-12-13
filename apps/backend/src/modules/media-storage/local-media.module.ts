import { Module, OnModuleInit } from '@nestjs/common';
import { LocalMediaService } from './local-media.service';

@Module({
  providers: [LocalMediaService],
  exports: [LocalMediaService],
})
export class LocalMediaModule implements OnModuleInit {
  constructor(private localMediaService: LocalMediaService) {}

  async onModuleInit() {
    await this.localMediaService.onModuleInit();
  }
}

