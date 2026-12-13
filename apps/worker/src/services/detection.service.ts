import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { HarmCategory, serializeContextMessages } from '../shared/prisma-types';
import { randomUUID } from 'crypto';

export interface CreateDetectionDto {
  userId: string;
  accountId: string;
  messageId: string;
  category: HarmCategory;
  confidence: number;
  reasoning: string;
  contextMessages: any[];
  /** Prompt-template version that produced this detection (e.g. PROMPT_VERSIONS.textHarm). */
  promptVersion?: string;
}

@Injectable()
export class DetectionService {
  private readonly logger = new Logger(DetectionService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Create a detection record
   */
  async createDetection(data: CreateDetectionDto) {
    try {
      // Check if detection already exists
      const existing = await this.prisma.detection.findUnique({
        where: { messageId: data.messageId },
      });

      if (existing) {
        this.logger.warn(`Detection already exists for message ${data.messageId}`);
        return existing;
      }

      const detection = await this.prisma.detection.create({
        data: {
          id: randomUUID(),
          User: {
            connect: { id: data.userId },
          },
          Account: {
            connect: { id: data.accountId },
          },
          Message: {
            connect: { id: data.messageId },
          },
          category: data.category,
          confidence: data.confidence,
          reasoning: data.reasoning,
          contextMessages: serializeContextMessages(data.contextMessages),
          isForwarded: false,
          promptVersion: data.promptVersion ?? null,
        },
      });

      this.logger.log(`Created detection ${detection.id} for message ${data.messageId} (account ${data.accountId}, user ${data.userId})`);
      return detection;
    } catch (error) {
      this.logger.error(`Failed to create detection: ${error.message}`, error.stack);
      throw error;
    }
  }
}

