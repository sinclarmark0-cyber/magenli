import { Module, forwardRef } from '@nestjs/common';
import { WhatsAppAccountService } from './account.service';
import { AccountsController } from './accounts.controller';
import { DatabaseModule } from '../../database/database.module';
import { ProfilePictureStorageModule } from '../profile-picture-storage/profile-picture-storage.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [DatabaseModule, ProfilePictureStorageModule, forwardRef(() => WhatsAppModule)],
  controllers: [AccountsController],
  providers: [WhatsAppAccountService],
  exports: [WhatsAppAccountService],
})
export class AccountsModule {}
