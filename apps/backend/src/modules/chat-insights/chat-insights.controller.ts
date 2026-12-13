import { Controller, Get, Post, Body, UseGuards, HttpCode, InternalServerErrorException } from '@nestjs/common';
import { CurrentUser } from '../../auth/user.decorator';
import { CurrentLanguage } from '../../decorators/current-language.decorator';
import { Language } from '../../types/language.types';
import { AccountId } from '../../auth/account-id.decorator';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { ChatInsightsService, ChatInsight } from './chat-insights.service';
import { GenerateInsightsDto } from './dto/generate-insights.dto';
import { QueueService } from '../../modules/queue/queue.service';
import { PrismaService } from '../../database/prisma.service';
import { WhatsAppAccountService } from '../accounts/account.service';

@Controller('chat-insights')
export class ChatInsightsController {
  constructor(
    private readonly chatInsightsService: ChatInsightsService,
    private readonly queueService: QueueService,
    private readonly prisma: PrismaService,
    private readonly accountService: WhatsAppAccountService,
  ) {}

  private transformInsight(insight: ChatInsight) {
    return {
      ...insight,
      topics: this.parseJsonField(insight.topics, []),
      messageBalance: this.parseJsonField(insight.messageBalance, null),
    };
  }

  private parseJsonField<T>(value: string | undefined | null, defaultValue: T): T {
    if (!value) return defaultValue;
    try {
      return JSON.parse(value);
    } catch {
      return defaultValue;
    }
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  async getAll(@CurrentUser() _user: any, @AccountId() accountId: string, @CurrentLanguage() _lang: string) {
    await this.accountService.validateOwnership(_user.userId, accountId);
    try {
      const insights = await this.chatInsightsService.findAllByAccount(accountId);

      // Get chat names from the most recent message per chat
      const chatIds = insights.map((i) => i.chatId);
      const chatNamesMap = await this.getChatNames(accountId, chatIds);

      // Transform insights with chat names
      const transformedInsights = insights.map((insight) => ({
        ...this.transformInsight(insight),
        chatName: chatNamesMap.get(insight.chatId) || null,
      }));

      // Deduplicate by chatName - keep the most recently analyzed insight
      // This handles cases where the same chat has multiple chatIds (different JID formats)
      const deduplicatedInsights = this.deduplicateByChatName(transformedInsights);

      return deduplicatedInsights;
    } catch (error: any) {
      throw new InternalServerErrorException('Failed to retrieve chat insights');
    }
  }

  /**
   * Deduplicate insights by chatName, keeping the most recently analyzed one.
   * This handles cases where the same contact has multiple chatIds due to
   * WhatsApp JID format changes (e.g., with/without country code).
   */
  private deduplicateByChatName(insights: any[]): any[] {
    const byName = new Map<string, any>();

    for (const insight of insights) {
      // Use chatName as key, or chatId if no name available
      const key = insight.chatName || insight.chatId;

      const existing = byName.get(key);
      if (!existing) {
        byName.set(key, insight);
      } else {
        // Keep the one with more recent lastAnalyzed date
        const existingDate = existing.lastAnalyzed ? new Date(existing.lastAnalyzed).getTime() : 0;
        const currentDate = insight.lastAnalyzed ? new Date(insight.lastAnalyzed).getTime() : 0;

        if (currentDate > existingDate) {
          byName.set(key, insight);
        }
      }
    }

    return Array.from(byName.values());
  }

  private async getChatNames(accountId: string, chatIds: string[]): Promise<Map<string, string>> {
    if (chatIds.length === 0) return new Map();

    // Get the most recent message for each chat to extract chatName
    const messages = await this.prisma.message.findMany({
      where: {
        accountId,
        chatId: { in: chatIds },
        chatName: { not: null },
      },
      orderBy: { timestamp: 'desc' },
      distinct: ['chatId'],
      select: { chatId: true, chatName: true },
    });

    return new Map(messages.map((m) => [m.chatId, m.chatName!]));
  }

  @Get('schedule/status')
  @UseGuards(JwtAuthGuard)
  async getSchedule(@CurrentUser() _user: any) {
    try {
      return {
        enabled: false,
        nextRun: null,
        lastRun: null,
      };
    } catch (error: any) {
      throw new InternalServerErrorException('Failed to retrieve schedule status');
    }
  }

  @Post('generate')
  @UseGuards(JwtAuthGuard)
  @HttpCode(202)
  async triggerGenerate(
    @CurrentUser() user: any,
    @AccountId() accountId: string,
    @Body() dto: GenerateInsightsDto,
    @CurrentLanguage() uiLanguage: Language,
  ) {
    await this.accountService.validateOwnership(user.userId, accountId);
    try {
      const jobId = await this.queueService.sendToChatInsightsQueue(accountId, dto.chatId, uiLanguage);
      return {
        jobId,
        status: 'queued',
      };
    } catch (error: any) {
      throw new InternalServerErrorException('Failed to queue chat insights generation');
    }
  }
}
