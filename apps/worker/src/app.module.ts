import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { SqliteQueueService } from './database/sqlite-queue.service';
import { MessageService } from './services/message.service';
import { DetectionService } from './services/detection.service';
import { ApiErrorHandlerService } from './services/api-error-handler.service';
import { LLMService } from './services/llm.service';
import { SttService } from './services/stt.service';
import { VisionService } from './services/vision.service';
import { AlertService } from './services/alert.service';
import { RateLimitService } from './services/rate-limit.service';
import { ConfigService as AppConfigService } from './services/config.service';
import { OpenRouterClientService } from './services/openrouter-client.service';
import { BudgetGuardService } from './services/budget-guard.service';
import { BehavioralTriggerService } from './services/behavioral-trigger.service';
import { SonioxSttService } from './services/soniox-stt.service';
import { ForwardingService } from './services/forwarding.service';
import { EmailService } from './services/email.service';
import { WhatsAppNotificationService } from './services/whatsapp-notification.service';
import { CleanupService } from './services/cleanup.service';
import { MessageDeletionService } from './services/message-deletion.service';
import { DetectionFilterService } from './services/detection-filter.service';
import { MediaDownloadService } from './services/media-download.service';
import { ChatInsightsSchedulerService } from './services/chat-insights-scheduler.service';
import { BehavioralAlertSchedulerService } from './services/behavioral-alert-scheduler.service';
import { BehavioralReportService } from './services/behavioral-report.service';
import { PromptGeneratorService } from './services/prompt-generator.service';
import { PiiRedactorService } from './services/pii-redactor.service';
import { EscalationPolicyService } from './services/escalation-policy.service';
import { MediaVerdictCacheService } from './services/media-verdict-cache.service';
import { AudioEscalationService } from './services/audio-escalation.service';
import { PushNotificationService } from './services/push-notification.service';
import { FrameExtractionService } from './services/frame-extraction.service';
import { TextProcessorService } from './processors/text-processor.service';
import { AudioProcessorService } from './processors/audio-processor.service';
import { ImageProcessorService } from './processors/image-processor.service';
import { VideoProcessorService } from './processors/video-processor.service';
import { AlertProcessorService } from './processors/alert-processor.service';
import { DeleteProcessorService } from './processors/delete-processor.service';
import { InsightsProcessorService } from './processors/insights-processor.service';
import { BehavioralAlertProcessorService } from './processors/behavioral-alert-processor.service';
import { WorkerController } from './worker.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    DatabaseModule,
  ],
  controllers: [WorkerController],
  providers: [
    SqliteQueueService,
    MessageService,
    DetectionService,
    ApiErrorHandlerService,
    PromptGeneratorService,
    PiiRedactorService,
    EscalationPolicyService,
    MediaVerdictCacheService,
    AudioEscalationService,
    LLMService,
    SttService,
    VisionService,
    AlertService,
    RateLimitService,
    AppConfigService,
    OpenRouterClientService,
    BudgetGuardService,
    BehavioralTriggerService,
    SonioxSttService,
    ForwardingService,
    EmailService,
    WhatsAppNotificationService,
    CleanupService,
    MessageDeletionService,
    DetectionFilterService,
    MediaDownloadService,
    ChatInsightsSchedulerService,
    BehavioralAlertSchedulerService,
    BehavioralReportService,
    PushNotificationService,
    FrameExtractionService,
    TextProcessorService,
    AudioProcessorService,
    ImageProcessorService,
    VideoProcessorService,
    AlertProcessorService,
    DeleteProcessorService,
    InsightsProcessorService,
    BehavioralAlertProcessorService,
  ],
})
export class AppModule {}
