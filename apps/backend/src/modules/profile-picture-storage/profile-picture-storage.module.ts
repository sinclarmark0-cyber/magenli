import { Module } from '@nestjs/common';
import { ProfilePictureStorageService } from './profile-picture-storage.service';
import { DatabaseModule } from '../../database/database.module';
import { LocalMediaModule } from '../media-storage/local-media.module';

@Module({
  imports: [DatabaseModule, LocalMediaModule],
  providers: [ProfilePictureStorageService],
  exports: [ProfilePictureStorageService],
})
export class ProfilePictureStorageModule {}
