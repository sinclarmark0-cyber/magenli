import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ConfigService as AppConfigService } from './config.service';

@Injectable()
export class MessageService {
  private readonly logger = new Logger(MessageService.name);

  constructor(
    private prisma: PrismaService,
    private appConfigService: AppConfigService,
  ) {}

  /**
   * Get message by ID with context messages
   */
  async getMessageWithContext(messageId: string) {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      include: {
        Detection: true,
      },
    });

    if (!message) {
      return null;
    }

    // Get context message count from config for this account
    const config = await this.appConfigService.getConfig(message.accountId);
    const contextCount = config.contextMessageCount;

    // Get context messages (previous messages in the same chat for this account)
    // CRITICAL: accountId filter prevents context leakage across accounts
    // STRATEGY 3: Exclude messages with harmful detections to prevent contamination
    const contextMessages = await this.prisma.message.findMany({
      where: {
        userId: message.userId,
        accountId: message.accountId,
        chatId: message.chatId,
        timestamp: {
          lt: message.timestamp,
        },
        id: {
          not: messageId,
        },
        // Exclude messages that have harmful detections
        Detection: {
          is: null, // No detection record exists for this message
        },
      },
      orderBy: {
        timestamp: 'desc',
      },
      take: contextCount,
      select: {
        id: true,
        senderName: true,
        content: true,
        type: true,
        timestamp: true,
      },
    });

    return {
      message,
      contextMessages: contextMessages.reverse(), // Reverse to get chronological order
    };
  }

  /**
   * Mark message as analyzed
   */
  async markAsAnalyzed(messageId: string) {
    return this.prisma.message.update({
      where: { id: messageId },
      data: {
        isAnalyzed: true,
      },
    });
  }

  /**
   * Update message with transcription
   */
  async updateWithTranscription(messageId: string, transcription: string) {
    return this.prisma.message.update({
      where: { id: messageId },
      data: {
        content: transcription,
      },
    });
  }

  /**
   * Mark message as terminally failed. Records the reason in a dedicated
   * column so the original WhatsApp content stays intact and the UI can
   * render the failure status alongside it.
   */
  async markAsFailed(messageId: string, errorMessage?: string) {
    return this.prisma.message.update({
      where: { id: messageId },
      data: {
        isAnalyzed: true,
        failureReason: errorMessage ?? 'Processing error',
      },
    });
  }
}

