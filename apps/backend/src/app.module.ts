import { Module, NestModule, MiddlewareConsumer, RequestMethod } from '@nestjs/common';
import { ConfigModule as NestConfigModule } from '@nestjs/config';
import { CacheModule } from '@nestjs/cache-manager';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database/database.module';
import { AccountsModule } from './modules/accounts/accounts.module';
import { WhatsAppModule } from './modules/whatsapp/whatsapp.module';
import { MessageModule } from './modules/message/message.module';
import { DetectionModule } from './modules/detection/detection.module';
import { ConfigModule } from './modules/config/config.module';
import { CleanupModule } from './modules/cleanup/cleanup.module';
import { InternalModule } from './modules/internal/internal.module';
import { E2eModule } from './modules/e2e/e2e.module';
import { ChatInsightsModule } from './modules/chat-insights/chat-insights.module';
import { BehavioralAlertsModule } from './modules/behavioral-alerts/behavioral-alerts.module';
import { TimelineModule } from './modules/timeline/timeline.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { BudgetModule } from './modules/budget/budget.module';
import { AppController, ApiController } from './app.controller';
import { HttpLoggerMiddleware } from './middleware/http-logger.middleware';
import { XssProtectionMiddleware } from './middleware/xss-protection.middleware';

@Module({
  imports: [
    NestConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    CacheModule.register({
      ttl: 30000, // 30 seconds default TTL
      isGlobal: true, // Make cache available throughout the app
    }),
    // Import order matters for shutdown: modules are destroyed in reverse order
    // WhatsAppModule should be destroyed before DatabaseModule to prevent race conditions
    DatabaseModule, // Will be destroyed last
    AuthModule,
    AccountsModule, // Account management
    MessageModule,
    DetectionModule,
    ConfigModule,
    ChatInsightsModule,
    BehavioralAlertsModule,
    TimelineModule, // Timeline & Risk progression tracking
    CleanupModule, // Cleanup module with scheduled tasks
    InternalModule, // Internal API endpoints
    E2eModule, // E2E test endpoints
    NotificationsModule, // Push notifications and WebSocket
    BudgetModule, // Local OpenRouter budget-exhaustion status
    WhatsAppModule, // Will be destroyed first
  ],
  controllers: [AppController, ApiController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // The internal email endpoint intentionally carries HTML payloads from
    // the worker. The global XSS middleware would HTML-escape those payloads,
    // so email clients would display raw source instead of rendered HTML.
    consumer
      .apply(HttpLoggerMiddleware, XssProtectionMiddleware)
      .exclude(
        { path: 'email/send', method: RequestMethod.POST },
        // Also cover the path as seen when the global /api prefix is applied.
        { path: 'api/email/send', method: RequestMethod.POST },
      )
      .forRoutes('*');
  }
}
