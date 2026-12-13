import { Injectable, Logger, BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { WhatsAppAccountService } from '../accounts/account.service';

export interface ConversationSummaryResult {
  summary: string;
}

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

interface ChatChoice {
  message: {
    content: string | null;
  };
}

interface ChatCompletionResponse {
  choices?: ChatChoice[];
}

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const MODEL_ALIASES: Readonly<Record<string, string>> = {
  'magenli-text-primary': 'google/gemini-2.5-flash-lite',
};

@Injectable()
export class ConversationSummaryService {
  private readonly logger = new Logger(ConversationSummaryService.name);
  private readonly SUMMARY_MAX_MESSAGES = 100;
  private readonly REQUEST_TIMEOUT_MS = 20000;
  private readonly SNAPSHOTS_TO_KEEP = 3;

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
    private accountService: WhatsAppAccountService,
  ) {}

  async generateSummary(
    userId: string,
    accountId: string,
    chatId: string,
    language: 'en' | 'he' | 'ru' = 'en',
  ): Promise<ConversationSummaryResult> {
    await this.accountService.validateOwnership(userId, accountId);

    const messageCount = await this.prisma.message.count({
      where: { accountId, chatId },
    });

    if (messageCount === 0) {
      throw new BadRequestException('No messages found for this conversation');
    }

    let existing: { summary: string } | null = null;
    try {
      existing = await this.findExistingSummary(accountId, chatId, language, messageCount);
    } catch (error: any) {
      this.logger.error(
        `Failed to read conversation summary for ${accountId}:${chatId}:${language}:${messageCount}: ${error.message}`,
        error.stack,
      );
    }
    if (existing) {
      this.logger.debug(
        `Returning persisted conversation summary for ${accountId}:${chatId}:${language}:${messageCount}`,
      );
      return { summary: existing.summary };
    }

    const messages = await this.prisma.message.findMany({
      where: { accountId, chatId },
      orderBy: { timestamp: 'desc' },
      take: this.SUMMARY_MAX_MESSAGES,
      select: {
        senderName: true,
        content: true,
        type: true,
        timestamp: true,
        fromMe: true,
        Detection: {
          select: {
            category: true,
          },
        },
      },
    });

    const chronological = [...messages].reverse();
    const prompt = this.buildPrompt(chronological, language);
    const summary = await this.callOpenRouter(prompt, accountId);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.conversationSummary.create({
          data: { accountId, chatId, language, messageCount, summary },
        });
        await this.pruneOldSnapshots(tx, accountId, chatId, language);
      });
    } catch (error: any) {
      this.logger.error(`Failed to save conversation summary: ${error.message}`, error.stack);
    }

    return { summary };
  }

  private findExistingSummary(
    accountId: string,
    chatId: string,
    language: 'en' | 'he' | 'ru',
    messageCount: number,
  ) {
    return this.prisma.conversationSummary.findUnique({
      where: {
        accountId_chatId_language_messageCount: {
          accountId,
          chatId,
          language,
          messageCount,
        },
      },
    });
  }

  private async pruneOldSnapshots(
    tx: Prisma.TransactionClient,
    accountId: string,
    chatId: string,
    language: string,
  ) {
    const latest = await tx.conversationSummary.findMany({
      where: { accountId, chatId, language },
      orderBy: { createdAt: 'desc' },
      take: this.SNAPSHOTS_TO_KEEP,
      select: { id: true },
    });
    const keepIds = latest.map((snapshot) => snapshot.id);

    await tx.conversationSummary.deleteMany({
      where: {
        accountId,
        chatId,
        language,
        id: { notIn: keepIds },
      },
    });
  }

  private buildPrompt(
    messages: Array<{
      senderName: string;
      content: string | null;
      type: string;
      timestamp: Date;
      fromMe: boolean;
      Detection: { category: string } | null;
    }>,
    language: 'en' | 'he' | 'ru',
  ): string {
    const languageName = language === 'he' ? 'Hebrew' : language === 'ru' ? 'Russian' : 'English';

    const conversationText = messages
      .map((msg) => {
        const sender = msg.fromMe ? 'Child' : msg.senderName || 'Contact';
        const body = this.formatMessageBody(msg);
        const flagged = msg.Detection ? ` [FLAGGED: ${msg.Detection.category}]` : '';
        return `${sender}: ${body}${flagged}`;
      })
      .join('\n');

    return `You are a helpful assistant summarizing a child's WhatsApp conversation for their parent.

Write a brief, parent-friendly overview in ${languageName} of the conversation below.
Focus on:
- Main topics discussed
- Overall tone
- Any key activities or plans mentioned
- Any potentially concerning patterns (without being alarmist)

Keep the summary concise (3-6 sentences). Do not quote messages verbatim. Messages marked with [FLAGGED: ...] were already detected as harmful and will be shown to the parent separately; you may mention the general concern but do not list categories.

Conversation:
${conversationText}`;
  }

  private formatMessageBody(msg: { content: string | null; type: string }): string {
    if (msg.content?.trim()) {
      return msg.content.trim();
    }
    switch (msg.type) {
      case 'IMAGE':
        return '[image]';
      case 'VIDEO':
        return '[video]';
      case 'AUDIO':
        return '[audio]';
      case 'STICKER':
        return '[sticker]';
      case 'POLL':
        return '[poll]';
      default:
        return '[media]';
    }
  }

  private async callOpenRouter(prompt: string, accountId: string): Promise<string> {
    const apiKey = this.configService.get<string>('OPENROUTER_API_KEY');
    if (!apiKey) {
      throw new InternalServerErrorException('OPENROUTER_API_KEY is required');
    }

    const rawModel =
      this.configService.get<string>('OPENROUTER_TEXT_MODEL_PRIMARY') ??
      'google/gemini-2.5-flash-lite';
    const model = rawModel.includes('/') ? rawModel : (MODEL_ALIASES[rawModel] ?? rawModel);

    const messages: ChatMessage[] = [
      { role: 'system', content: prompt },
      { role: 'user', content: 'Please provide the summary.' },
    ];

    const body = {
      model,
      messages,
      temperature: 0.5,
      max_tokens: 400,
      // Cheapest provider first, restricted to endpoints that don't
      // store/train on prompts.
      provider: { sort: 'price', data_collection: 'deny' },
    };

    this.logger.log(`Requesting conversation summary for account ${accountId} from OpenRouter`);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://github.com/magenli-app',
          'X-Title': 'MAGENLI-APP',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        this.logger.error(`OpenRouter summary request failed: ${response.status} ${text}`);
        throw new InternalServerErrorException(`Summary generation failed: ${response.statusText}`);
      }

      const data = (await response.json()) as ChatCompletionResponse;
      const content = data.choices?.[0]?.message?.content?.trim();

      if (!content) {
        throw new InternalServerErrorException('Summary generation returned empty content');
      }

      this.logger.log(`Conversation summary generated successfully for account ${accountId}`);
      return content;
    } catch (error: any) {
      if (error.name === 'AbortError') {
        this.logger.error(`OpenRouter summary request timed out after ${this.REQUEST_TIMEOUT_MS}ms`);
        throw new InternalServerErrorException('Summary generation timed out. Please try again.');
      }
      this.logger.error(`Failed to generate conversation summary: ${error.message}`, error.stack);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
