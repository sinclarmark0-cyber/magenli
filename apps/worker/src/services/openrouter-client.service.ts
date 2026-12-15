import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

/**
 * Legacy short/alias model names mapped to full OpenRouter model IDs.
 * Names already containing "/" pass through unchanged.
 */
const MODEL_MAP: Readonly<Record<string, string>> = {
  'magenli-text-primary': 'google/gemini-2.5-flash-lite',
  'magenli-text-fallback': 'openai/gpt-4.1-mini',
  'magenli-vision': 'google/gemini-2.5-flash-lite',
  'magenli-topics': 'google/gemini-2.5-flash-lite',
  'magenli-sentiment': 'google/gemini-2.5-flash-lite',
  'magenli-relationship': 'google/gemini-2.5-flash-lite',
  'magenli-behavioral': 'google/gemini-2.5-flash',
  'magenli-escalation': 'google/gemini-2.5-flash',
  'magenli-audio-escalation': 'google/gemini-2.5-flash',
  'gpt-4o': 'openai/gpt-4o',
  'gemini-2.0-flash-001': 'google/gemini-2.5-flash-lite',
  'gpt-4o-mini': 'openai/gpt-4.1-mini',
  'gemini-2.5-flash': 'google/gemini-2.5-flash-lite',
  'mistral-small-3.2': 'google/gemini-2.5-flash-lite',
  'qwen3-8b': 'google/gemini-2.0-flash-001',
};

/**
 * OpenRouter provider-routing preference attached to every chat completion
 * (extra request-body field forwarded by the OpenAI SDK):
 * - sort: "price" pins strict cheapest-first provider order (fallbacks stay
 *   active, so a degraded cheap provider fails over rather than failing).
 * - data_collection: "deny" restricts routing to providers that don't store
 *   prompts or train on them — required for children's message data.
 */
export const OPENROUTER_PROVIDER_PREFERENCES = {
  sort: 'price',
  data_collection: 'deny',
} as const;

export type OpenRouterChatCompletionParams =
  OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming & {
    provider?: typeof OPENROUTER_PROVIDER_PREFERENCES;
  };

export function createOpenRouterCompletion(
  client: OpenAI,
  params: OpenRouterChatCompletionParams,
): Promise<OpenAI.Chat.Completions.ChatCompletion> {
  return client.chat.completions.create(params);
}

@Injectable()
export class OpenRouterClientService {
  private readonly logger = new Logger(OpenRouterClientService.name);
  private readonly client: OpenAI;

  constructor(private configService: ConfigService) {
    const apiKey = this.configService.get<string>('OPENROUTER_API_KEY');
    if (!apiKey) {
      throw new Error('OPENROUTER_API_KEY environment variable is required.');
    }

    const timeoutMsRaw = this.configService.get<string>('OPENROUTER_TIMEOUT_MS');
    const maxRetriesRaw = this.configService.get<string>('OPENROUTER_MAX_RETRIES');
    const timeout = timeoutMsRaw ? Number(timeoutMsRaw) : 30_000;
    const maxRetries = maxRetriesRaw ? Number(maxRetriesRaw) : 2;

    this.client = new OpenAI({
      apiKey,
      baseURL: 'https://openrouter.ai/api/v1',
      defaultHeaders: {
        'HTTP-Referer': 'https://github.com/magenli-app',
        'X-Title': 'MAGENLI-APP',
      },
      timeout: Number.isFinite(timeout) ? timeout : 30_000,
      maxRetries: Number.isFinite(maxRetries) ? maxRetries : 2,
    });

    this.logger.log('OpenRouter client initialized');
  }

  async getChatClient(_accountId: string): Promise<OpenAI> {
    return this.client;
  }

  resolveModel(model: string): string {
    if (model.includes('/')) {
      return model;
    }
    return MODEL_MAP[model] ?? model;
  }
}
