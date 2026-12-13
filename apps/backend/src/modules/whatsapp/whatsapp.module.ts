import { Module, forwardRef } from '@nestjs/common';
import { WhatsAppManagerService } from './whatsapp-manager.service';
import { WhatsAppClientLifecycleService } from './whatsapp-client-lifecycle.service';
import { WhatsAppConnectionManagerService } from './whatsapp-connection-manager.service';
import { WhatsAppMessageOperationsService } from './whatsapp-message-operations.service';
import { MessageIngestionService } from './message-ingestion.service';
import { BaileysAuthStoreService } from './baileys-auth-store.service';
import { GroupCacheService } from './group-cache.service';
import { ChannelCacheService } from './channel-cache.service';
import { ContactCacheService } from './contact-cache.service';
import { ProfilePictureService } from './profile-picture.service';
import { WhatsAppHistorySyncService } from './whatsapp-history-sync.service';
import { WhatsAppDisconnectAlertService } from './whatsapp-disconnect-alert.service';
import { WhatsAppController } from './whatsapp.controller';
import { MessageModule } from '../message/message.module';
import { QueueModule } from '../queue/queue.module';
import { ConfigModule } from '../config/config.module';
import { AuthModule } from '../../auth/auth.module';
import { LocalMediaModule } from '../media-storage/local-media.module';
import { EmailModule } from '../email/email.module';
import { AccountsModule } from '../accounts/accounts.module';
import { DatabaseModule } from '../../database/database.module';
import { ProfilePictureStorageModule } from '../profile-picture-storage/profile-picture-storage.module';
import { ProfilePictureRefreshSchedulerService } from '../profile-picture-storage/profile-picture-refresh-scheduler.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    MessageModule,
    QueueModule,
    ConfigModule,
    forwardRef(() => AuthModule),
    LocalMediaModule,
    EmailModule,
    AccountsModule,
    DatabaseModule,
    forwardRef(() => ProfilePictureStorageModule),
    NotificationsModule,
  ],
  controllers: [WhatsAppController],
  providers: [
    WhatsAppManagerService,
    WhatsAppClientLifecycleService,
    WhatsAppConnectionManagerService,
    WhatsAppMessageOperationsService,
    MessageIngestionService,
    WhatsAppHistorySyncService,
    WhatsAppDisconnectAlertService,
    BaileysAuthStoreService,
    GroupCacheService,
    ChannelCacheService,
    ContactCacheService,
    ProfilePictureService,
    ProfilePictureRefreshSchedulerService,
  ],
  exports: [WhatsAppManagerService, MessageIngestionService, ChannelCacheService, GroupCacheService, ContactCacheService],
})
export class WhatsAppModule {}

