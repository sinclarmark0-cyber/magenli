import { Controller, Post, Body, Headers, UnauthorizedException, Logger } from '@nestjs/common';
import { LLMService } from './services/llm.service';

@Controller('worker')
export class WorkerController {
  private readonly logger = new Logger(WorkerController.name);

  constructor(
    private llmService: LLMService,
  ) {}

  @Post('analyze-user-insights')
  async analyzeUserInsights(
    @Body() data: {
      accountId: string;
      messages: any[];
      language: string;
    },
    @Headers('x-internal-api-key') internalApiKey?: string,
  ) {
    // Verify internal API key for security
    const expectedKey = process.env.INTERNAL_API_KEY;
    if (expectedKey && internalApiKey !== expectedKey) {
      this.logger.warn(`[analyzeUserInsights] Invalid internal API key provided`);
      throw new UnauthorizedException('Invalid internal API key');
    }

    this.logger.log(
      `[analyzeUserInsights] Processing ${data.messages.length} messages for account ${data.accountId} in ${data.language}`
    );

    try {
      const insights = await this.llmService.analyzeUserInsights(
        data.messages,
        data.language,
        data.accountId,
      );

      this.logger.log(`[analyzeUserInsights] Analysis completed for account ${data.accountId}`);
      return insights;
    } catch (error: any) {
      this.logger.error(
        `[analyzeUserInsights] Failed: ${error.message}`,
        error.stack
      );
      throw error;
    }
  }
}
