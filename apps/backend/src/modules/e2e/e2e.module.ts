import { Module } from '@nestjs/common';
import { E2eController } from './e2e.controller';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [WhatsAppModule, AccountsModule],
  controllers: [E2eController],
})
export class E2eModule {}
