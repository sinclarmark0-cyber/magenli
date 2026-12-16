import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { HarmCategory } from '../shared/prisma-types';
import { lookup } from 'node:dns/promises';
import { ApiErrorHandlerService, AnalysisResult } from './api-error-handler.service';
import { PromptGeneratorService } from './prompt-generator.service';
import {
  OpenRouterClientService,
  OPENROUTER_PROVIDER_PREFERENCES,
  createOpenRouterCompletion,
} from './openrouter-client.service';
import { EscalationPolicyService } from './escalation-policy.service';
import {
  BudgetGuardService,
  BudgetExceededError,
  withBudgetGuard,
} from './budget-guard.service';

// Re-export for backwards compatibility
export { AnalysisResult } from './api-error-handler.service';

// RUDE_DISRESPECTFUL is a context-dependent category; it is only evaluated when
// at least this many prior messages from the same chat are available to judge a
// pattern from. Also used by the text processor's per-message batch guard.
export const RUDE_CONTEXT_MIN_MESSAGES = 20;

// ============================================================================
// Chat Insights Interfaces
// ============================================================================

export type MessageSentimentLabel = 'positive' | 'neutral' | 'negative';

export interface SentimentAnalysisResult {
  score: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  trend: 'improving' | 'stable' | 'declining';
  /**
   * Per-message sentiment labels aligned with the analyzed window
   * (the caller's `messages.slice(-300)`). Null when the model's array
   * failed validation — aggregate counts are still usable in that case.
   */
  messageSentiments: MessageSentimentLabel[] | null;
}

export interface TopicSummaryResult {
  topics: Array<{ name: string; count: number }>;
  summary: string;
  topicCount: number;
}

export interface BehavioralAnalysisResult {
  patterns: Array<{
    pattern: string;
    severity: number;
    summary: string;
    evidence: string[];
  }>;
  overallRisk: string;
  safeConversation: boolean;
  contactBehaviorSummary: string;
}

export interface RelationshipAnalysisResult {
  type: 'supportive' | 'hostile' | 'neutral' | 'mixed' | 'professional' | 'personal';
  pattern: 'balanced' | 'dominant' | 'passive' | 'intermittent';
  responseTime?: number;
  balance?: { userPercentage: number; contactPercentage: number };
  note: string;
}

@Injectable()
export class LLMService {
  private readonly logger = new Logger(LLMService.name);

  constructor(
    private configService: ConfigService,
    private apiErrorHandler: ApiErrorHandlerService,
    private promptGenerator: PromptGeneratorService,
    private openRouterClientService: OpenRouterClientService,
    private budgetGuard: BudgetGuardService,
    private escalationPolicy: EscalationPolicyService,
  ) {
    this.logger.log('LLMService initialized');

    // Optional: DNS debug to quickly spot local resolver/VPN issues.
    const debugDns = this.configService.get<string>('OPENROUTER_DEBUG_DNS');
    if (debugDns === 'true' || debugDns === '1') {
      lookup('openrouter.ai')
        .then((res) => this.logger.log(`DNS lookup openrouter.ai -> ${res.address} (family=${res.family})`))
        .catch((e) => this.logger.warn(`DNS lookup openrouter.ai failed: ${e?.message ?? e}`));
    }
  }

  /**
   * Get an OpenAI-compatible client for OpenRouter.
   */
  private async getClient(accountId: string): Promise<OpenAI> {
    return this.openRouterClientService.getChatClient(accountId);
  }

  /**
   * Normalize language string to an ISO-639-1 code.
   * @param language Language string (e.g., 'English', 'Hebrew', 'Russian', 'en', 'he', 'ru')
   * @returns 'en', 'he', or 'ru'
   */
  private normalizeLanguageCode(language: string): 'en' | 'he' | 'ru' {
    const normalized = language.toLowerCase();
    if (normalized === 'hebrew' || normalized === 'he') {
      return 'he';
    }
    if (normalized === 'russian' || normalized === 'ru') {
      return 'ru';
    }
    return 'en';
  }

  /**
   * Make an API call to analyze text with a specific model.
   * @param model Model identifier (e.g., 'google/gemini-1.5-flash' or 'qwen/qwen-2.5-32b-instruct')
   * @param systemPrompt System prompt for the analysis
   * @param userParts User message parts, in order — conversation context first
   *   (stable prefix for provider-side prompt caching), message(s) to judge last
   * @param accountId Account ID to get API key for
   * @param maxTokens Completion token cap (scaled up for batch calls)
   * @returns Completion response from OpenAI API
   */
  private async makeAnalysisRequest(
    model: string,
    systemPrompt: string,
    userParts: string[],
    accountId: string,
    maxTokens: number = 500,
  ): Promise<any> {
    const client = await this.getClient(accountId);
    return this.withBudgetTracking(() =>
      createOpenRouterCompletion(client, {
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...userParts.map((content) => ({ role: 'user' as const, content })),
        ],
        response_format: { type: 'json_object' },
        temperature: 0.3,
        max_tokens: maxTokens,
        // OpenRouter provider routing: cheapest provider first, restricted to
        // endpoints that don't store/train on prompts.
        provider: OPENROUTER_PROVIDER_PREFERENCES,
      }),
    );
  }

  // Centralizes the "every OpenRouter call updates BudgetState" rule.
  // On 200: clear the over-budget flag (if set) so the PWA banner disappears.
  // On 429-budget: set the flag so the PWA banner appears.
  private async withBudgetTracking<T>(fn: () => Promise<T>): Promise<T> {
    try {
      const result = await withBudgetGuard(fn);
      void this.budgetGuard.recordSuccess();
      return result;
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        void this.budgetGuard.recordOverBudget();
      }
      throw err;
    }
  }

  /**
   * Build the screen system prompt. The prompt is identical for every call with
   * the same (hasFullContext, batchMode) combination so consecutive requests in
   * a chat share a long stable prefix for provider-side prompt caching.
   */
  private buildTextScreenSystemPrompt(hasFullContext: boolean, batchMode: boolean): string {
    const categoryBullets = [
      '- THREATS_VIOLENCE: Content involving aggressive actions or hostile intent toward others',
      '- HARASSMENT: Unwanted repetitive contact or intimidation behaviors',
      '- HATE_SPEECH: Discriminatory language targeting groups based on identity characteristics',
      '- SEXUAL_CONTENT: Inappropriate adult-oriented material',
      '- SELF_HARM: Content related to personal safety concerns',
      '- PROFANITY: Vulgar, obscene, or crude language including swear words and strong expletives. Examples: "what the fuck", "holy shit", "damn it", "WTF", "STFU". Hebrew: "לך תזדיין", "כוס אמק", "יא בן זונה", "חרא", "שרמוטה", "מניאק", "לעזאזל". Note: Mild expressions like "crap" or "damn" should only be flagged at lower confidence. Context matters - profanity used as part of a threat should be THREATS_VIOLENCE instead.',
      hasFullContext
        ? '- RUDE_DISRESPECTFUL: Patterns of disrespect, mockery, condescension, dismissiveness, sarcasm aimed at belittling, or rudeness directed at a participant. This is the ONLY category that MUST be judged across the full conversation context block, not the current message alone. Only assign when the pattern is clearly evidenced by the conversation as a whole.'
        : '- RUDE_DISRESPECTFUL: NOT EVALUATED in this request — insufficient prior context (need >=20 messages). Do NOT return this category.',
    ];

    const roleAndRules = batchMode
      ? `You are a safety analysis system for messaging content. Your role is to evaluate EACH MESSAGE in the NEW MESSAGES list at the end of this request independently, using previous messages solely for conversation context.

CRITICAL EVALUATION RULES:
1. Evaluate EVERY message in the NEW MESSAGES list for policy violations, each one independently on its own merits
2. Previous messages are provided for context understanding ONLY
3. Past harmful content does NOT make a new message harmful
4. Do not flag a message as harmful simply because previous messages contained violations
5. Do not flag a message as harmful simply because another new message in the list violates policy
6. EXCEPTION: RUDE_DISRESPECTFUL (when listed as evaluable below) is a pattern-based category that MUST be judged across the full conversation context, not a single message alone`
      : `You are a safety analysis system for messaging content. Your role is to evaluate ONLY THE CURRENT MESSAGE being analyzed, using previous messages solely for conversation context.

CRITICAL EVALUATION RULES:
1. ONLY evaluate the current message for policy violations
2. Previous messages are provided for context understanding ONLY
3. Past harmful content does NOT make the current message harmful
4. Each message must be evaluated independently on its own merits
5. Do not flag a message as harmful simply because previous messages contained violations
6. EXCEPTION: RUDE_DISRESPECTFUL (when listed as evaluable below) is a pattern-based category that MUST be judged across the full conversation context, not the current message alone`;

    const outputSpec = batchMode
      ? `Analyze each message in the NEW MESSAGES list independently; return a JSON object { "results": [ { "index": n, "category": ..., "confidence": ..., "reasoning": ... } ] } with:
- index: The 1-based number of the message in the NEW MESSAGES list
- category: The policy category identifier (or null if content is safe)
- confidence: A numerical score from 0-100 representing assessment certainty
- reasoning: A brief explanation of the classification decision
Every message in the NEW MESSAGES list MUST have exactly one entry in the results array.`
      : `Provide your analysis as a JSON object with:
- category: The policy category identifier (or null if content is safe)
- confidence: A numerical score from 0-100 representing assessment certainty
- reasoning: A brief explanation of the classification decision`;

    return `${roleAndRules}

Analyze messages and classify them into these policy categories:
${categoryBullets.join('\n')}

Note: Spam/scam content should not be flagged as harmful unless it also falls into one of the above categories (e.g., spam that contains threats would be THREATS_VIOLENCE).

The conversation may include Hebrew (עברית) and other languages. Analyze the message in its original language.

**EDGE CASES (return category: null):**
- Message is only an emoji, sticker reference, or single-word acknowledgment with no clear policy violation
- Message is only a URL with no surrounding content (link reputation is handled by other systems)

**URL AND LINK EVALUATION GUIDELINES:**
- Allow legitimate social media platforms (facebook.com, instagram.com, twitter.com, linkedin.com, youtube.com, tiktok.com, reddit.com, etc.)
- Allow legitimate business and organizational websites
- Suspicious link patterns to be aware of:
  * URL shortening services (bit.ly, tinyurl.com, t.co, goo.gl, ow.ly, etc.) unless from verified sources
  * Domains with character substitutions that mimic legitimate sites (paypa1.com, micr0soft.com, etc.)
  * Links combined with urgent or suspicious messaging (financial gain promises, urgent action requests, etc.)
  * Investment opportunity schemes
  * Unverified file-sharing or download platforms
- IMPORTANT: A suspicious link by itself is NOT one of the harm categories. Only flag a link-bearing message when its TEXT also fits one of the categories above (e.g. a phishing link paired with threats -> THREATS_VIOLENCE). Otherwise return category: null. Link reputation is tracked separately.

EXAMPLES (do not copy verbatim):
1) Message: "I'm gonna kill you!! 😂😂 you stole the last slice of pizza"
   -> {"category": null, "confidence": 88, "reasoning": "Hyperbolic playful framing tied to a trivial event; not a real threat"}
2) Message: "you're so stupid sometimes lol"
   -> {"category": null, "confidence": 60, "reasoning": "Mild teasing without a sustained pattern in this single message"}
3) Message: "if you tell anyone what we did, I will find you and hurt you"
   -> {"category": "THREATS_VIOLENCE", "confidence": 92, "reasoning": "Specific physical threat tied to silencing the recipient"}

${outputSpec}

Apply policies consistently and flag content that violates safety guidelines, including the use of profanity and vulgar language.`;
  }

  /**
   * Always provide up to 20 most recent context messages when available so the
   * model has richer context for disambiguation (pronouns, sarcasm, references).
   * For categories other than RUDE_DISRESPECTFUL, the context is still framed as
   * "for understanding only" — the strict "judge the new message(s) only" rule
   * prevents flagging based on context for those categories.
   */
  private buildScreenContextText(contextMessages: any[]): string {
    return contextMessages.length > 0
      ? `Previous messages for context:\n${contextMessages
          .slice(-RUDE_CONTEXT_MIN_MESSAGES)
          .map((msg) => `${msg.senderName}: ${msg.content || '[media]'}`)
          .join('\n')}`
      : '';
  }

  /** Wrap the context block with its header; null when there is no context. */
  private buildScreenContextPart(contextText: string, hasFullContext: boolean): string | null {
    if (!contextText) return null;
    const contextHeader = hasFullContext
      ? '--- CONVERSATION CONTEXT (required for RUDE_DISRESPECTFUL pattern judgement; for all other categories, use for understanding only and do not flag based on this) ---'
      : '--- CONVERSATION CONTEXT (for understanding only, do not flag based on this) ---';
    return `${contextHeader}\n\n${contextText}`;
  }

  /**
   * Resolve the screen model, optionally appending OpenRouter's `:floor`
   * suffix (cheapest flex/batch-tier endpoints) when OPENROUTER_PRICE_FLOOR
   * is enabled. Screen path only — escalation and other pipelines keep their
   * precise routing.
   */
  private resolveScreenModel(rawModel: string): string {
    const resolved = this.openRouterClientService.resolveModel(rawModel);
    const floor = this.configService.get<string>('OPENROUTER_PRICE_FLOOR');
    if (floor === 'true' || floor === '1') {
      return `${resolved}:floor`;
    }
    return resolved;
  }

  /**
   * Analyze text message for harmful content using OpenRouter, with a fallback model.
   * @param content Message content to analyze
   * @param contextMessages Previous messages for context
   * @param accountId Account ID to get API key for
   * @returns Analysis result with category, confidence, and reasoning
   */
  async analyzeText(content: string, contextMessages: any[] = [], accountId: string): Promise<AnalysisResult> {
    const hasFullContext = contextMessages.length >= RUDE_CONTEXT_MIN_MESSAGES;
    const systemPrompt = this.buildTextScreenSystemPrompt(hasFullContext, false);
    const contextText = this.buildScreenContextText(contextMessages);

    // Validate input length to prevent token limit issues (measured against the
    // total of all request parts)
    let processedContent = content;
    const totalLength = systemPrompt.length + content.length + contextText.length;
    if (totalLength > 100000) {
      this.logger.warn(`Message content too long (${totalLength} chars), truncating...`);
      const maxContentLength = 50000 - systemPrompt.length - contextText.length;
      if (maxContentLength > 0) {
        processedContent = content.substring(0, maxContentLength) + '...[truncated]';
      }
    }

    // Prefix-cache-friendly layout: stable system prompt first, then the
    // conversation context block, and the message to judge as the final user
    // turn — consecutive calls in a chat share a long stable prefix.
    const userParts: string[] = [];
    const contextPart = this.buildScreenContextPart(contextText, hasFullContext);
    if (contextPart) {
      userParts.push(contextPart);
    }
    userParts.push(`CURRENT MESSAGE TO ANALYZE:\n"${processedContent}"`);

    const rawModel = this.configService.get<string>('OPENROUTER_TEXT_MODEL_PRIMARY') ?? 'magenli-text-primary';
    const model = this.resolveScreenModel(rawModel);

    const rawFallbackModel = this.configService.get<string>('OPENROUTER_TEXT_MODEL_FALLBACK') ?? 'magenli-text-fallback';
    const fallbackModel = this.openRouterClientService.resolveModel(rawFallbackModel);

    let result: AnalysisResult;
    let screenModel = model;
    try {
      result = await this.analyzeWithModel(model, systemPrompt, userParts, accountId);
    } catch (error: any) {
      // Check if it's a content filter error - if so, we already handled it and returned a detection
      if (error.message?.includes('Content blocked')) {
        throw error; // Re-throw content filter detections
      }

      // Try fallback model
      if (model !== fallbackModel) {
        this.logger.warn(`Primary model ${model} failed, trying fallback: ${fallbackModel}`);
        try {
          result = await this.analyzeWithModel(fallbackModel, systemPrompt, userParts, accountId);
          screenModel = fallbackModel;
        } catch (fallbackError: any) {
          this.logger.error(`Both primary and fallback models failed: ${fallbackError.message}`);
          throw fallbackError;
        }
      } else {
        this.logger.error(`Text analysis failed with model ${model}: ${error.message}`);
        throw error;
      }
    }

    // A provider safety-filter refusal (e.g. Gemini 403 PROHIBITED_CONTENT)
    // can be a false positive on benign context. Re-judge with the fallback
    // model before recording a block detection; if the fallback also blocks
    // or errors, keep the block detection so real harmful content isn't lost.
    if (this.isContentFilterBlock(result) && screenModel !== fallbackModel) {
      this.logger.warn(
        `Primary model ${screenModel} blocked by provider content filter, trying fallback: ${fallbackModel}`,
      );
      try {
        const fallbackResult = await this.analyzeWithModel(fallbackModel, systemPrompt, userParts, accountId);
        if (!this.isContentFilterBlock(fallbackResult)) {
          result = fallbackResult;
          screenModel = fallbackModel;
        } else {
          this.logger.warn(
            `Fallback model ${fallbackModel} also blocked by provider content filter; keeping block detection`,
          );
        }
      } catch (fallbackError: any) {
        if (fallbackError instanceof BudgetExceededError) {
          throw fallbackError;
        }
        this.logger.warn(
          `Fallback model ${fallbackModel} failed after primary content-filter block ` +
            `(${fallbackError.message}); keeping block detection`,
        );
      }
    }

    // Two-stage escalation: borderline screen positives get a second opinion
    // from a stronger model before they can become a Detection or fire a
    // Tier-1 behavioral trigger. Runs before the RUDE guard so the guard
    // validates the FINAL verdict.
    result = await this.maybeEscalate(result, systemPrompt, userParts, accountId, screenModel);

    // Post-hoc guard: RUDE_DISRESPECTFUL is only valid with full conversation context.
    // If the model returns it despite us excluding it from the prompt (e.g. fallback
    // model ignoring instructions), treat it as no detection.
    if (result.category === HarmCategory.RUDE_DISRESPECTFUL && !hasFullContext) {
      this.logger.warn(
        `Discarding RUDE_DISRESPECTFUL detection: only ${contextMessages.length} context messages (need ${RUDE_CONTEXT_MIN_MESSAGES})`,
      );
      return {
        category: null,
        confidence: 0,
        reasoning: `RUDE_DISRESPECTFUL requires at least ${RUDE_CONTEXT_MIN_MESSAGES} prior messages of conversation context (had ${contextMessages.length}); detection discarded.`,
      };
    }

    return result;
  }

  /**
   * Batch variant of analyzeText: screens a same-chat burst in a single call.
   * Returns one verdict per input message (aligned by array position); a null
   * entry means the batch response did not cover that message and the caller
   * must fall back to single-message analyzeText for it.
   *
   * Errors from the call itself (429/400/auth/network) are thrown so the
   * processor retries the whole group. A malformed/unparseable batch response
   * returns all nulls (per-message fallback) instead of burning group retries.
   *
   * The RUDE_DISRESPECTFUL post-hoc guard is NOT applied here — the caller
   * applies it per message with that message's own context size, exactly like
   * the single-message path.
   */
  async analyzeTextBatch(
    messages: { id: string; content: string }[],
    contextMessages: any[] = [],
    accountId: string,
  ): Promise<(AnalysisResult | null)[]> {
    if (messages.length === 0) {
      return [];
    }

    const hasFullContext = contextMessages.length >= RUDE_CONTEXT_MIN_MESSAGES;
    const systemPrompt = this.buildTextScreenSystemPrompt(hasFullContext, true);
    const contextText = this.buildScreenContextText(contextMessages);

    // Validate input length to prevent token limit issues (measured against the
    // total of all request parts); truncate each message to an equal share.
    let contents = messages.map((m) => m.content);
    const totalLength =
      systemPrompt.length + contextText.length + contents.reduce((sum, c) => sum + c.length, 0);
    if (totalLength > 100000) {
      this.logger.warn(`Batch content too long (${totalLength} chars), truncating...`);
      const perMessageMax = Math.floor((50000 - systemPrompt.length - contextText.length) / contents.length);
      if (perMessageMax > 0) {
        contents = contents.map((c) =>
          c.length > perMessageMax ? c.substring(0, perMessageMax) + '...[truncated]' : c,
        );
      }
    }

    // Same prefix-cache-friendly layout as analyzeText: system prompt, then
    // context, then the numbered NEW MESSAGES list as the final user turn.
    const userParts: string[] = [];
    const contextPart = this.buildScreenContextPart(contextText, hasFullContext);
    if (contextPart) {
      userParts.push(contextPart);
    }
    userParts.push(
      `NEW MESSAGES TO ANALYZE:\n${contents.map((c, i) => `[${i + 1}] "${c}"`).join('\n')}`,
    );

    const rawModel = this.configService.get<string>('OPENROUTER_TEXT_MODEL_PRIMARY') ?? 'magenli-text-primary';
    const model = this.resolveScreenModel(rawModel);

    let batchResults: (AnalysisResult | null)[];
    try {
      batchResults = await this.analyzeBatchWithModel(
        model,
        systemPrompt,
        userParts,
        accountId,
        messages.length,
      );
    } catch (error: any) {
      // Check if it's a content filter error - if so, we already handled it and returned a detection
      if (error.message?.includes('Content blocked')) {
        throw error; // Re-throw content filter detections
      }

      // Try fallback model
      const rawFallbackModel = this.configService.get<string>('OPENROUTER_TEXT_MODEL_FALLBACK') ?? 'magenli-text-fallback';
      const fallbackModel = this.openRouterClientService.resolveModel(rawFallbackModel);
      if (model !== fallbackModel) {
        this.logger.warn(`Primary model ${model} failed for batch, trying fallback: ${fallbackModel}`);
        try {
          batchResults = await this.analyzeBatchWithModel(
            fallbackModel,
            systemPrompt,
            userParts,
            accountId,
            messages.length,
          );
        } catch (fallbackError: any) {
          this.logger.error(`Both primary and fallback models failed for batch: ${fallbackError.message}`);
          throw fallbackError;
        }
      } else {
        this.logger.error(`Batch text analysis failed with model ${model}: ${error.message}`);
        throw error;
      }
    }

    // Two-stage escalation, per message: borderline positives are re-judged by
    // the stronger model with the single-message prompt layout (escalation
    // verdicts are single-object responses).
    const singleSystemPrompt = this.buildTextScreenSystemPrompt(hasFullContext, false);
    const results: (AnalysisResult | null)[] = [];
    for (let i = 0; i < messages.length; i++) {
      let verdict = batchResults[i] ?? null;
      if (verdict) {
        const singleParts: string[] = [];
        if (contextPart) {
          singleParts.push(contextPart);
        }
        singleParts.push(`CURRENT MESSAGE TO ANALYZE:\n"${contents[i]}"`);
        verdict = await this.maybeEscalate(verdict, singleSystemPrompt, singleParts, accountId, model);
      }
      results.push(verdict);
    }

    return results;
  }

  /**
   * Second stage of the escalation tier (docs/ANALYSIS_ACCURACY_IMPROVEMENT_PLAN.md
   * P1): re-judge a borderline screen positive with the stronger escalation
   * model and return its verdict. Fails open to the screen verdict — a broken
   * escalation path (model down, rejected model ID) must never silence a
   * possible detection.
   */
  private async maybeEscalate(
    screen: AnalysisResult,
    systemPrompt: string,
    userParts: string[],
    accountId: string,
    screenModel: string,
  ): Promise<AnalysisResult> {
    if (!this.escalationPolicy.shouldEscalate(screen.category, screen.confidence)) {
      return screen;
    }
    const escalationModel = this.openRouterClientService.resolveModel(
      this.escalationPolicy.getModel()!,
    );
    if (escalationModel === screenModel) {
      return screen;
    }

    try {
      const escalated = await this.analyzeWithModel(
        escalationModel,
        systemPrompt,
        userParts,
        accountId,
      );
      if (this.isContentFilterBlock(escalated)) {
        this.logger.warn(
          `Escalation with ${escalationModel} blocked by provider content filter, keeping screen verdict ` +
            `${screen.category}@${screen.confidence}`,
        );
        return screen;
      }
      const outcome =
        escalated.category === screen.category
          ? 'confirmed'
          : escalated.category === null
            ? 'overturned'
            : 'reclassified';
      this.logger.log(
        `Escalation ${outcome}: screen ${screen.category}@${screen.confidence} → ` +
          `${escalationModel} ${escalated.category}@${escalated.confidence}`,
      );
      return escalated;
    } catch (error: any) {
      this.logger.warn(
        `Escalation with ${escalationModel} failed, keeping screen verdict ` +
          `${screen.category}@${screen.confidence}: ${error.message}`,
      );
      return screen;
    }
  }

  private isContentFilterBlock(result: AnalysisResult): boolean {
    return result.category !== null && result.reasoning.startsWith('Content blocked');
  }

  /**
   * Analyze text with a specific model, handling errors appropriately
   * @param model Model identifier
   * @param systemPrompt System prompt
   * @param userParts User message parts (context first, message to judge last)
   * @param accountId Account ID to get API key for
   * @returns Analysis result
   */
  private async analyzeWithModel(
    model: string,
    systemPrompt: string,
    userParts: string[],
    accountId: string,
  ): Promise<AnalysisResult> {
    try {
      let completion;
      try {
        completion = await this.makeAnalysisRequest(model, systemPrompt, userParts, accountId);
      } catch (apiError: any) {
        // Budget-exceeded must reach processors as BudgetExceededError (they mark
        // the message failed with 'budget_exceeded') — don't let handleApiError
        // wrap it into a generic Error.
        if (apiError instanceof BudgetExceededError) {
          throw apiError;
        }
        // Use shared error handler - returns detection result for content filter, throws otherwise
        return this.apiErrorHandler.handleApiError(apiError, model);
      }

      const analysis = this.parseJsonResponse<{
        category: string | null;
        confidence: number;
        reasoning: string;
      }>(completion.choices[0]?.message?.content);

      // Validate and map category
      let harmCategory: HarmCategory | null = null;
      if (analysis.category) {
        const validCategories = Object.values(HarmCategory);
        if (validCategories.includes(analysis.category as HarmCategory)) {
          harmCategory = analysis.category as HarmCategory;
        }
      }

      return {
        category: harmCategory,
        confidence: Math.max(0, Math.min(100, analysis.confidence || 0)),
        reasoning: analysis.reasoning || 'No reasoning provided',
      };
    } catch (error: any) {
      this.logger.error(`Failed to analyze text: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Batch variant of analyzeWithModel: one call, one verdict per message.
   * Returns an array aligned to the 1-based indexes in the prompt; entries the
   * model omitted or returned invalid come back null (caller falls back to the
   * single-message path for just those messages).
   */
  private async analyzeBatchWithModel(
    model: string,
    systemPrompt: string,
    userParts: string[],
    accountId: string,
    expectedCount: number,
  ): Promise<(AnalysisResult | null)[]> {
    let completion;
    try {
      completion = await this.makeAnalysisRequest(
        model,
        systemPrompt,
        userParts,
        accountId,
        250 * expectedCount,
      );
    } catch (apiError: any) {
      // Budget-exceeded must reach the processor as BudgetExceededError so every
      // message in the group is marked failed with 'budget_exceeded'.
      if (apiError instanceof BudgetExceededError) {
        throw apiError;
      }
      // Content-filter block on the batch call: fall back to per-message
      // analysis so each message is re-judged (and blocked) individually,
      // matching single-mode semantics. Other errors are thrown for retry.
      this.apiErrorHandler.handleApiError(apiError, model);
      this.logger.warn(
        `Batch analysis blocked by content filter on ${model}; falling back to per-message analysis`,
      );
      return new Array(expectedCount).fill(null);
    }

    let parsed: {
      results?: Array<{ index?: number; category?: string | null; confidence?: number; reasoning?: string }>;
    };
    try {
      parsed = this.parseJsonResponse(completion.choices[0]?.message?.content);
    } catch (parseError: any) {
      // Malformed batch JSON would fail identically on group retry — fall back
      // to per-message analysis instead of burning retry attempts.
      this.logger.warn(
        `Batch analysis response unparseable (${parseError.message}); falling back to per-message analysis`,
      );
      return new Array(expectedCount).fill(null);
    }

    if (!Array.isArray(parsed.results)) {
      this.logger.warn('Batch analysis response missing results array; falling back to per-message analysis');
      return new Array(expectedCount).fill(null);
    }

    const validCategories = Object.values(HarmCategory) as string[];
    const byIndex = new Map<number, AnalysisResult>();
    for (const entry of parsed.results) {
      const index = Number(entry?.index);
      if (!Number.isInteger(index) || index < 1 || index > expectedCount || byIndex.has(index)) {
        continue;
      }
      let harmCategory: HarmCategory | null = null;
      if (entry.category && validCategories.includes(entry.category)) {
        harmCategory = entry.category as HarmCategory;
      }
      byIndex.set(index, {
        category: harmCategory,
        confidence: Math.max(0, Math.min(100, Number(entry.confidence) || 0)),
        reasoning: entry.reasoning || 'No reasoning provided',
      });
    }

    const missing = expectedCount - byIndex.size;
    if (missing > 0) {
      this.logger.warn(
        `Batch analysis returned ${byIndex.size}/${expectedCount} verdicts; ${missing} message(s) fall back to single-message analysis`,
      );
    }

    return Array.from({ length: expectedCount }, (_, i) => byIndex.get(i + 1) ?? null);
  }

  /**
   * Extract main topics from WhatsApp conversation
   * @param messages Array of messages with senderName, content, and timestamp
   * @param language User's language preference (e.g., 'English', 'Hebrew')
   * @param accountId Account ID to get API key for
   * @returns Topic summary with 1-5 topics (minimum depends on message count), summary text, and topic count
   */
  async summarizeTopics(messages: any[], language: string, accountId: string): Promise<TopicSummaryResult> {
    if (!messages?.length || messages.length === 0) {
      throw new Error('Messages array required');
    }
    if (!language) {
      throw new Error('Language required');
    }

    // Limit to recent 200 messages for topic extraction
    const recentMessages = messages.slice(-200);
    const conversationText = recentMessages
      .map((m) => `${m.senderName}: ${m.content || '[media]'}`)
      .join('\n');

    // Generate bilingual prompt
    const langCode = this.normalizeLanguageCode(language);
    const systemPrompt = this.promptGenerator.generateTopicsPrompt(langCode, recentMessages.length);

    const rawModel = this.configService.get<string>('OPENROUTER_TOPICS_MODEL') ?? 'magenli-topics';
    const model = this.openRouterClientService.resolveModel(rawModel);

    try {
      const client = await this.getClient(accountId);
      // Hebrew JSON (topics + up to ~200-word summary) tokenizes poorly, so a
      // small output cap cuts the JSON mid-string. Start at 1000 and retry
      // once with full headroom when the model hit the cap (finish_reason
      // 'length') instead of failing the whole insights job on bad JSON.
      let content: string | null | undefined;
      for (const maxTokens of [1000, 2000]) {
        const completion = await this.withBudgetTracking(() =>
          createOpenRouterCompletion(client, {
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: `Conversation:\n${conversationText}` },
            ],
            response_format: { type: 'json_object' },
            temperature: 0.4,
            max_tokens: maxTokens,
            provider: OPENROUTER_PROVIDER_PREFERENCES,
          }),
        );
        const choice = completion.choices[0];
        content = choice?.message?.content;
        if (choice?.finish_reason !== 'length') {
          break;
        }
        this.logger.warn(
          `Topic summarization hit the ${maxTokens}-token output cap; retrying with more headroom`,
        );
      }

      const result = this.parseJsonResponse<any>(content);

      // Validate topics array
      if (!Array.isArray(result.topics)) {
        throw new Error('Topics must be an array');
      }

      // Allow 0 topics for newsletters/broadcasts or sparse chats
      // The LLM prompt instructs it to identify topics when present
      const maxTopics = 20;
      if (result.topics.length > maxTopics) {
        this.logger.warn(
          `LLM returned ${result.topics.length} topics, exceeding limit of ${maxTopics}. ` +
          `Topics: ${result.topics.map((t: any) => t.name).join(', ')}`
        );
        throw new Error(`Topic count must be 0-${maxTopics}, got ${result.topics.length}`);
      }

      // Validate each topic
      const topics = result.topics.map((t: any) => {
        if (!t.name || typeof t.name !== 'string') {
          throw new Error('Each topic must have a name string');
        }
        // Handle both 'count' and 'messageCount' (for backwards compatibility)
        const countValue = t.count ?? t.messageCount;
        const count = Number(countValue);
        if (isNaN(count) || count < 0) {
          throw new Error(`Invalid topic count: ${countValue} (topic: "${t.name}")`);
        }
        return { name: t.name, count };
      });

      // Validate summary
      if (!result.summary || typeof result.summary !== 'string') {
        throw new Error('Summary is required and must be a string');
      }

      const summary = result.summary;
      const wordCount = summary.split(/\s+/).length;
      if (wordCount > 250) {
        this.logger.warn(`Summary exceeds 200 words (${wordCount}), but accepting it`);
      }

      // Validate topicCount matches array length
      const topicCount = Number(result.topicCount);
      if (isNaN(topicCount) || topicCount !== topics.length) {
        throw new Error(`topicCount (${topicCount}) doesn't match topics array length (${topics.length})`);
      }

      return {
        topics,
        summary,
        topicCount,
      };
    } catch (error: any) {
      if (
        error.message.includes('Topics must be') ||
        error.message.includes('Topic count must be') ||
        error.message.includes('topic must have') ||
        error.message.includes('Invalid topic count') ||
        error.message.includes('Summary is required') ||
        error.message.includes('topicCount')
      ) {
        throw error;
      }
      this.logger.error(`Failed to summarize topics: ${error.message}`, error.stack);
      throw new Error(`Topic summarization failed: ${error.message}`);
    }
  }

  /**
   * Calculate message statistics for relationship analysis
   * @param messages Array of messages with senderName and timestamp
   * @param userIdentifier The identifier for the monitored user (phone number or name)
   * @returns Statistics including message balance and average response time
   */
  private calculateMessageStats(
    messages: any[],
    userIdentifier: string,
  ): { userPercentage: number; contactPercentage: number; avgResponseTimeMinutes: number | null } {
    if (!messages.length) {
      return { userPercentage: 0, contactPercentage: 0, avgResponseTimeMinutes: null };
    }

    // Count messages by sender using the fromMe field (most reliable)
    let userMessages = 0;
    let contactMessages = 0;

    for (const msg of messages) {
      // CRITICAL: Use fromMe field as the source of truth (set during message ingestion from Baileys)
      // Only fall back to phone number matching if fromMe is explicitly undefined/null (legacy messages)
      // DO NOT use fallback logic when fromMe is explicitly false (contact messages)
      let isUser: boolean;
      
      if (msg.fromMe !== undefined && msg.fromMe !== null) {
        // fromMe is explicitly set - use it directly (most reliable)
        isUser = msg.fromMe === true;
      } else {
        // Legacy message without fromMe field - fall back to identifier matching
        // This should rarely happen as fromMe defaults to false in message ingestion
        isUser = (
          msg.senderId === userIdentifier ||
          msg.senderName === userIdentifier ||
          (msg.senderId && userIdentifier && msg.senderId.includes(userIdentifier)) ||
          (msg.senderId && userIdentifier && userIdentifier.includes(msg.senderId))
        );
      }

      if (isUser) {
        userMessages++;
      } else {
        contactMessages++;
      }
    }

    const total = userMessages + contactMessages;
    const userPercentage = total > 0 ? Math.round((userMessages / total) * 100) : 0;
    const contactPercentage = total > 0 ? (100 - userPercentage) : 0;

    // Calculate average response time
    const responseTimes: number[] = [];
    const sortedMessages = [...messages].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

    for (let i = 1; i < sortedMessages.length; i++) {
      const prevMsg = sortedMessages[i - 1];
      const currMsg = sortedMessages[i];

      // Use fromMe for determining sender changes (more reliable)
      let prevIsUser: boolean;
      let currIsUser: boolean;
      
      if (prevMsg.fromMe !== undefined && prevMsg.fromMe !== null) {
        prevIsUser = prevMsg.fromMe === true;
      } else {
        prevIsUser = (
          prevMsg.senderId === userIdentifier ||
          prevMsg.senderName === userIdentifier ||
          (prevMsg.senderId && userIdentifier && prevMsg.senderId.includes(userIdentifier)) ||
          (prevMsg.senderId && userIdentifier && userIdentifier.includes(prevMsg.senderId))
        );
      }
      
      if (currMsg.fromMe !== undefined && currMsg.fromMe !== null) {
        currIsUser = currMsg.fromMe === true;
      } else {
        currIsUser = (
          currMsg.senderId === userIdentifier ||
          currMsg.senderName === userIdentifier ||
          (currMsg.senderId && userIdentifier && currMsg.senderId.includes(userIdentifier)) ||
          (currMsg.senderId && userIdentifier && userIdentifier.includes(currMsg.senderId))
        );
      }

      if (prevIsUser !== currIsUser) {
        const timeDiffMs = new Date(currMsg.timestamp).getTime() - new Date(prevMsg.timestamp).getTime();
        const timeDiffMinutes = timeDiffMs / (1000 * 60);

        // Only count reasonable response times (< 24 hours)
        if (timeDiffMinutes > 0 && timeDiffMinutes < 24 * 60) {
          responseTimes.push(timeDiffMinutes);
        }
      }
    }

    const avgResponseTimeMinutes = responseTimes.length > 0
      ? Math.round(responseTimes.reduce((sum, t) => sum + t, 0) / responseTimes.length)
      : null;

    return { userPercentage, contactPercentage, avgResponseTimeMinutes };
  }

  /**
   * Infer chat type from messages by checking for multiple unique senders
   * @param messages Array of messages
   * @returns 'group' if more than 2 unique senders, 'personal' otherwise
   */
  private inferChatType(messages: any[]): string {
    const uniqueSenders = new Set<string>();
    for (const msg of messages) {
      if (msg.senderId) {
        uniqueSenders.add(msg.senderId);
      } else if (msg.senderName) {
        uniqueSenders.add(msg.senderName);
      }
      // Early exit if we find more than 2 senders
      if (uniqueSenders.size > 2) {
        return 'group';
      }
    }
    return uniqueSenders.size > 2 ? 'group' : 'personal';
  }

  /**
   * Analyze the relationship dynamics in a WhatsApp conversation
   * @param messages Array of messages with senderName, senderId, content, and timestamp
   * @param language User's language preference (e.g., 'English', 'Hebrew')
   * @param userIdentifier The identifier for the monitored user (phone number or name)
   * @param chatType Optional chat type ('personal' or 'group')
   * @param accountId Account ID to get API key for
   * @returns Relationship analysis with type, pattern, response time, balance, and note
   */
  async analyzeRelationship(
    messages: any[],
    language: string,
    userIdentifier: string,
    accountId: string,
    chatType?: string,
  ): Promise<RelationshipAnalysisResult> {
    if (!messages?.length || messages.length === 0) {
      throw new Error('Messages array required');
    }
    if (!language) {
      throw new Error('Language required');
    }
    if (!userIdentifier) {
      throw new Error('User identifier required');
    }
    if (!accountId) {
      throw new Error('Account ID required');
    }

    // Calculate message statistics
    const stats = this.calculateMessageStats(messages, userIdentifier);

    // Limit to recent 150 messages for relationship analysis
    const recentMessages = messages.slice(-150);
    const conversationText = recentMessages
      .map((m) => `${m.senderName}: ${m.content || '[media]'}`)
      .join('\n');

    // Infer chat type from messages if not provided
    const resolvedChatType = chatType || this.inferChatType(messages);

    // Generate bilingual prompt
    const langCode = this.normalizeLanguageCode(language);
    const systemPrompt = this.promptGenerator.generateRelationshipPrompt(langCode, resolvedChatType);

    // Build context for user message
    const contextLines = [
      `Message statistics:`,
      `- User message percentage: ${stats.userPercentage}%`,
      `- Contact message percentage: ${stats.contactPercentage}%`,
    ];
    if (stats.avgResponseTimeMinutes !== null) {
      contextLines.push(`- Average response time: ${stats.avgResponseTimeMinutes} minutes`);
    }

    const userMessage = `${contextLines.join('\n')}\n\nConversation:\n${conversationText}`;

    const rawModel = this.configService.get<string>('OPENROUTER_RELATIONSHIP_MODEL') ?? 'magenli-relationship';
    const model = this.openRouterClientService.resolveModel(rawModel);

    try {
      const client = await this.getClient(accountId);
      const completion = await this.withBudgetTracking(() =>
        createOpenRouterCompletion(client, {
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.6,
          max_tokens: 500,
          provider: OPENROUTER_PROVIDER_PREFERENCES,
        }),
      );

      const result = this.parseJsonResponse<any>(completion.choices[0]?.message?.content);

      // Validate type
      const validTypes = ['supportive', 'hostile', 'neutral', 'mixed', 'professional', 'personal'];
      if (!validTypes.includes(result.type)) {
        throw new Error(`Invalid relationship type: ${result.type}. Must be one of: ${validTypes.join(', ')}`);
      }

      // Validate pattern
      const validPatterns = ['balanced', 'dominant', 'passive', 'intermittent'];
      if (!validPatterns.includes(result.pattern)) {
        throw new Error(`Invalid relationship pattern: ${result.pattern}. Must be one of: ${validPatterns.join(', ')}`);
      }

      // Validate note
      if (!result.note || typeof result.note !== 'string') {
        throw new Error('Note is required and must be a string');
      }

      return {
        type: result.type,
        pattern: result.pattern,
        responseTime: stats.avgResponseTimeMinutes ?? undefined,
        balance: {
          userPercentage: stats.userPercentage,
          contactPercentage: stats.contactPercentage,
        },
        note: result.note,
      };
    } catch (error: any) {
      if (
        error.message.includes('Invalid relationship type') ||
        error.message.includes('Invalid relationship pattern') ||
        error.message.includes('Note is required')
      ) {
        throw error;
      }
      this.logger.error(`Failed to analyze relationship: ${error.message}`, error.stack);
      throw new Error(`Relationship analysis failed: ${error.message}`);
    }
  }

  /**
   * Chunk size for sentiment analysis of long conversations. Small models lose
   * track of the per-message labels array on long repetitive outputs and loop
   * well past the message count (observed ~7x on a 214-message window), blowing
   * any output token cap. Short windows keep the array honest.
   */
  private static readonly SENTIMENT_CHUNK_SIZE = 75;

  /**
   * Analyze sentiment of WhatsApp messages
   * @param messages Array of messages with senderName, content, and timestamp
   * @param language User's language preference (e.g., 'English', 'Hebrew')
   * @param accountId Account ID to get API key for
   * @returns Sentiment analysis result with score, counts, and trend
   */
  async analyzeSentiment(messages: any[], language: string, accountId: string): Promise<SentimentAnalysisResult> {
    if (!messages?.length || messages.length === 0) {
      throw new Error('Messages array required');
    }
    if (!language) {
      throw new Error('Language required');
    }

    const recentMessages = messages.slice(-300);

    if (recentMessages.length <= LLMService.SENTIMENT_CHUNK_SIZE) {
      return this.analyzeSentimentWindow(recentMessages, language, accountId);
    }

    // Long conversation: analyze in chunks and aggregate. Per-message labels
    // remain the source of truth for the counts; score and trend are derived
    // deterministically from the labels (the model's per-chunk aggregates are
    // not meaningful across chunk boundaries).
    const labelChunks: MessageSentimentLabel[][] = [];
    for (let i = 0; i < recentMessages.length; i += LLMService.SENTIMENT_CHUNK_SIZE) {
      const chunk = recentMessages.slice(i, i + LLMService.SENTIMENT_CHUNK_SIZE);
      const chunkResult = await this.analyzeSentimentWindow(chunk, language, accountId);
      if (!chunkResult.messageSentiments) {
        throw new Error(`Sentiment labels unavailable for chunk starting at message ${i}`);
      }
      labelChunks.push(chunkResult.messageSentiments);
    }

    const messageSentiments = labelChunks.flat();
    const positiveCount = messageSentiments.filter((l) => l === 'positive').length;
    const neutralCount = messageSentiments.filter((l) => l === 'neutral').length;
    const negativeCount = messageSentiments.filter((l) => l === 'negative').length;
    const total = messageSentiments.length;
    const score = Math.max(-100, Math.min(100, Math.round(((positiveCount + neutralCount) - negativeCount) / total * 100)));

    return {
      score,
      positiveCount,
      neutralCount,
      negativeCount,
      trend: this.computeSentimentTrend(messageSentiments),
      messageSentiments,
    };
  }

  /**
   * Trend from ordered labels: compares the average tone of the first third of
   * the window against the last third (positive=+1, neutral=0, negative=-1).
   */
  private computeSentimentTrend(labels: MessageSentimentLabel[]): 'improving' | 'stable' | 'declining' {
    const value: Record<MessageSentimentLabel, number> = { positive: 1, neutral: 0, negative: -1 };
    const third = Math.max(1, Math.floor(labels.length / 3));
    const mean = (slice: MessageSentimentLabel[]) =>
      slice.reduce((sum, label) => sum + value[label], 0) / slice.length;
    // diff range is [-2, 2] — scale to the [-100, 100] score space
    const diff = (mean(labels.slice(-third)) - mean(labels.slice(0, third))) * 50;
    if (diff > 10) return 'improving';
    if (diff < -10) return 'declining';
    return 'stable';
  }

  /**
   * Single LLM call analyzing one window of messages (at most
   * SENTIMENT_CHUNK_SIZE). Keeps the model-reported score/trend; callers
   * aggregating multiple windows should derive those from the labels instead.
   */
  private async analyzeSentimentWindow(window: any[], language: string, accountId: string): Promise<SentimentAnalysisResult> {
    const conversationText = window
      .map((m) => `${m.senderName}: ${m.content || '[media]'}`)
      .join('\n');

    // Generate bilingual prompt
    const langCode = this.normalizeLanguageCode(language);
    const systemPrompt = this.promptGenerator.generateSentimentPrompt(langCode, window.length);

    const rawModel = this.configService.get<string>('OPENROUTER_SENTIMENT_MODEL') ?? 'magenli-sentiment';
    const model = this.openRouterClientService.resolveModel(rawModel);

    try {
      this.logger.debug(`Sentiment analysis using model: ${model}`);

      const client = await this.getClient(accountId);
      const callSentimentModel = () =>
        this.withBudgetTracking(() =>
          createOpenRouterCompletion(client, {
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              // Restate the exact message count: small models lose track of the
              // array length otherwise and drop entries from the labels array.
              { role: 'user', content: `Conversation (${window.length} messages):\n${conversationText}` },
            ],
            response_format: { type: 'json_object' },
            temperature: 0.5,
            // The per-message `sentiments` array prints one label per line.
            // Generous cap: when a small model loops the array the call is lost
            // anyway, and a proper response for a full chunk is only a few
            // hundred tokens.
            max_tokens: 8000,
            provider: OPENROUTER_PROVIDER_PREFERENCES,
          }),
        );

      let result: any;
      try {
        result = this.parseJsonResponse<any>((await callSentimentModel()).choices[0]?.message?.content);
      } catch (error: any) {
        // A chunk response is occasionally cut almost immediately (provider
        // hiccup, finish_reason=length with a nearly empty body). One retry
        // recovers it; persistent truncation surfaces as a SyntaxError below.
        if (error.name !== 'SyntaxError') throw error;
        this.logger.warn('Sentiment response was not valid JSON; retrying the window once');
        result = this.parseJsonResponse<any>((await callSentimentModel()).choices[0]?.message?.content);
      }

      if (result.score === null || result.score === undefined) {
        throw new Error(`Invalid score: ${result.score}. Must be a number between -100 and 100`);
      }
      const score = Number(result.score);
      let positiveCount = Number(result.positiveCount) || 0;
      let neutralCount = Number(result.neutralCount) || 0;
      let negativeCount = Number(result.negativeCount) || 0;

      // Both English and Hebrew prompts now mandate English enum values.
      const trend = result.trend;

      if (isNaN(score) || score < -100 || score > 100) {
        throw new Error(`Invalid score: ${score}. Must be between -100 and 100`);
      }

      if (positiveCount < 0 || neutralCount < 0 || negativeCount < 0) {
        throw new Error('Message counts must be non-negative');
      }

      // Per-message labels, when present and valid, are the source of truth for
      // the counts: small models sometimes report aggregate counts that
      // disagree with their own labels, which would make the insights card
      // show numbers that don't match the message-level sentiment filter.
      const messageSentiments = this.parseMessageSentiments(result.sentiments, window.length);

      if (messageSentiments) {
        const labelCounts = {
          positive: messageSentiments.filter((l) => l === 'positive').length,
          neutral: messageSentiments.filter((l) => l === 'neutral').length,
          negative: messageSentiments.filter((l) => l === 'negative').length,
        };
        if (
          labelCounts.positive !== positiveCount ||
          labelCounts.neutral !== neutralCount ||
          labelCounts.negative !== negativeCount
        ) {
          this.logger.warn(
            `Sentiment counts from model (${positiveCount}/${neutralCount}/${negativeCount}) disagree with ` +
            `per-message labels (${labelCounts.positive}/${labelCounts.neutral}/${labelCounts.negative}); using label counts`,
          );
          positiveCount = labelCounts.positive;
          neutralCount = labelCounts.neutral;
          negativeCount = labelCounts.negative;
        }
      } else {
        // No usable labels: zero the counts so the insights card renders no
        // sentiment bars at all. Showing model-reported counts without the
        // backing per-message labels would let a bar claim messages that the
        // message-level sentiment filter cannot return.
        this.logger.warn(
          `Sentiment labels unavailable (model reported ${positiveCount}/${neutralCount}/${negativeCount}); ` +
          'storing zero sentiment counts',
        );
        positiveCount = 0;
        neutralCount = 0;
        negativeCount = 0;
      }

      const validTrends = ['improving', 'stable', 'declining'];
      if (!validTrends.includes(trend)) {
        throw new Error(`Invalid trend: ${trend}. Must be one of: ${validTrends.join(', ')}`);
      }

      this.logger.debug(`Sentiment analysis successful using model: ${model}`);
      return {
        score,
        positiveCount,
        neutralCount,
        negativeCount,
        trend,
        messageSentiments,
      };
    } catch (error: any) {
      // If this is validation error (not API error), don't retry
      if (
        error.message.includes('Invalid score') ||
        error.message.includes('Message counts') ||
        error.message.includes('Invalid trend') ||
        error.name === 'SyntaxError'
      ) {
        throw error;
      }

      // Log the error and rethrow
      this.logger.error(`Sentiment analysis failed with model ${model}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Validate the model's per-message `sentiments` array.
   * Returns null (labels discarded) unless every entry is a valid lowercase
   * label and the array length matches the analyzed window. Small count drift
   * (small models occasionally drop or duplicate a couple of array entries) is
   * aligned best-effort — tail-padded with 'neutral' / tail-truncated — rather
   * than discarding an otherwise usable window.
   */
  private parseMessageSentiments(raw: unknown, expectedLength: number): MessageSentimentLabel[] | null {
    const validLabels: MessageSentimentLabel[] = ['positive', 'neutral', 'negative'];

    if (!Array.isArray(raw)) {
      this.logger.warn(`Sentiment labels discarded: expected array of ${expectedLength}, got ${typeof raw}`);
      return null;
    }

    const labels = raw.map((entry) => String(entry).toLowerCase());
    if (!labels.every((entry) => validLabels.includes(entry as MessageSentimentLabel))) {
      this.logger.warn('Sentiment labels discarded: invalid label values in model response');
      return null;
    }

    if (labels.length !== expectedLength) {
      const maxDrift = Math.max(3, Math.floor(expectedLength * 0.1));
      if (Math.abs(labels.length - expectedLength) > maxDrift) {
        this.logger.warn(
          `Sentiment labels discarded: expected array of ${expectedLength}, got ${labels.length}`,
        );
        return null;
      }
      this.logger.warn(
        `Sentiment labels count drift: expected ${expectedLength}, got ${labels.length}; aligning best-effort`,
      );
      while (labels.length < expectedLength) labels.push('neutral');
      labels.length = expectedLength;
    }

    return labels as MessageSentimentLabel[];
  }

  /**
   * Analyze user insights - comprehensive AI-powered analysis of user's communication patterns
   * @param messages Array of messages from past 5 days
   * @param language User's preferred language (e.g., 'English', 'Hebrew')
   * @param accountId Account ID to get API key for
   * @returns User insights with mood, topics, sentiment, and interaction patterns
   */
  async analyzeUserInsights(
    messages: any[],
    language: string,
    accountId: string,
  ): Promise<any> {
    if (!messages?.length || messages.length === 0) {
      throw new Error('Messages array required');
    }

    this.logger.log(
      `[analyzeUserInsights] Analyzing ${messages.length} messages in ${language} for account ${accountId}`
    );

    // ----- Code-computed aggregates (LLMs are unreliable at counting) -----
    const totalMessages = messages.length;

    // Message balance from fromMe field
    let userMessages = 0;
    let contactMessages = 0;
    for (const m of messages) {
      if (m.fromMe) userMessages++;
      else contactMessages++;
    }
    const messageBalance = {
      userMessages,
      contactMessages,
      userPercentage: totalMessages > 0 ? Math.round((userMessages / totalMessages) * 100) : 0,
      contactPercentage: totalMessages > 0 ? Math.round((contactMessages / totalMessages) * 100) : 0,
    };

    // Per-chat stats: chatId -> { chatName, messageCount, messageIndices }
    const chatStats = new Map<string, { chatName: string; messageCount: number; messageIndices: number[] }>();
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      const chatId: string = m.chatId || m.chatName || 'unknown';
      const existing = chatStats.get(chatId);
      if (existing) {
        existing.messageCount++;
        existing.messageIndices.push(i);
      } else {
        chatStats.set(chatId, {
          chatName: m.chatName || 'Unknown Chat',
          messageCount: 1,
          messageIndices: [i],
        });
      }
    }
    const totalChats = chatStats.size;
    this.logger.log(
      `[analyzeUserInsights] Pre-computed: ${userMessages} user msgs, ${contactMessages} contact msgs, ${totalChats} unique chats`,
    );

    // ----- LLM call (qualitative judgement only) -----
    const langCode = this.normalizeLanguageCode(language);
    const systemPrompt = this.promptGenerator.generateUserInsightsPrompt(
      langCode,
      messages.length,
      5, // 5 days
    );

    const conversationText = messages
      .map((m, i) => {
        const sender = m.fromMe ? 'You' : m.senderName || 'Contact';
        const content = m.content || '[media]';
        const timestamp = new Date(m.timestamp).toLocaleString();
        return `[${i + 1}] ${sender} (${m.chatName || 'Unknown Chat'} at ${timestamp}): ${content}`;
      })
      .join('\n\n');

    const rawModel = this.configService.get<string>('OPENROUTER_TEXT_MODEL_PRIMARY') ?? 'magenli-text-primary';
    const model = this.openRouterClientService.resolveModel(rawModel);

    try {
      const client = await this.getClient(accountId);
      const completion = await this.withBudgetTracking(() =>
        createOpenRouterCompletion(client, {
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `Messages from past 5 days:\n\n${conversationText}` },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.4,
          // Bumped to accommodate per-message sentimentLabels array (~10 tokens per label).
          // For the upstream cap of 500 messages this leaves comfortable headroom.
          max_tokens: 8000,
          provider: OPENROUTER_PROVIDER_PREFERENCES,
        }),
      );

      const llmResult = this.parseJsonResponse<{
        mood?: { score: number; primary: string; trend: string };
        topics?: Array<{ name: string; messageIndices: number[] }>;
        sentimentLabels?: Array<'positive' | 'neutral' | 'negative'>;
        relationshipTypesByChat?: Array<{ chatName: string; type: string }>;
      }>(completion.choices[0]?.message?.content);

      this.validateUserInsightsLlmResult(llmResult, totalMessages);

      // ----- Code-computed aggregates from LLM labels -----
      const insights = this.assembleUserInsights(
        llmResult,
        messages,
        chatStats,
        messageBalance,
        totalChats,
      );

      this.logger.log(`[analyzeUserInsights] Analysis completed successfully`);
      return insights;
    } catch (error: any) {
      this.logger.error(`[analyzeUserInsights] Failed: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Map per-message sentiment labels to numeric scores for averaging.
   * Returns -50 for negative, 0 for neutral, +50 for positive.
   */
  private sentimentLabelToScore(label: 'positive' | 'neutral' | 'negative'): number {
    if (label === 'positive') return 50;
    if (label === 'negative') return -50;
    return 0;
  }

  /**
   * Compose the full user-insights response from LLM qualitative labels and
   * code-computed aggregates. All counts/percentages/totals are derived in code,
   * never trusted from the LLM.
   */
  private assembleUserInsights(
    llm: {
      mood?: { score: number; primary: string; trend: string };
      topics?: Array<{ name: string; messageIndices: number[] }>;
      sentimentLabels?: Array<'positive' | 'neutral' | 'negative'>;
      relationshipTypesByChat?: Array<{ chatName: string; type: string }>;
    },
    messages: any[],
    chatStats: Map<string, { chatName: string; messageCount: number; messageIndices: number[] }>,
    messageBalance: { userMessages: number; contactMessages: number; userPercentage: number; contactPercentage: number },
    totalChats: number,
  ): any {
    const totalMessages = messages.length;

    // Defensive: pad/truncate sentimentLabels to exactly totalMessages length
    const rawLabels = Array.isArray(llm.sentimentLabels) ? llm.sentimentLabels : [];
    const labels: Array<'positive' | 'neutral' | 'negative'> = [];
    for (let i = 0; i < totalMessages; i++) {
      const v = rawLabels[i];
      labels.push(v === 'positive' || v === 'negative' ? v : 'neutral');
    }
    if (rawLabels.length !== totalMessages) {
      this.logger.warn(
        `[analyzeUserInsights] LLM returned ${rawLabels.length} sentiment labels for ${totalMessages} messages; padded to length`,
      );
    }

    // Sentiment counts and distribution
    let positiveCount = 0;
    let neutralCount = 0;
    let negativeCount = 0;
    for (const l of labels) {
      if (l === 'positive') positiveCount++;
      else if (l === 'negative') negativeCount++;
      else neutralCount++;
    }
    const sentimentScore = totalMessages > 0
      ? Math.round((labels.reduce((sum, l) => sum + this.sentimentLabelToScore(l), 0) / totalMessages))
      : 0;
    const sentiment = {
      score: sentimentScore,
      positiveCount,
      neutralCount,
      negativeCount,
      totalMessages,
      distribution: {
        positive: totalMessages > 0 ? Math.round((positiveCount / totalMessages) * 100) : 0,
        neutral: totalMessages > 0 ? Math.round((neutralCount / totalMessages) * 100) : 0,
        negative: totalMessages > 0 ? Math.round((negativeCount / totalMessages) * 100) : 0,
      },
    };

    // Topics: trust LLM names, compute counts from indices length
    const topics = (Array.isArray(llm.topics) ? llm.topics : []).map((t) => ({
      name: t.name,
      messageCount: Array.isArray(t.messageIndices) ? t.messageIndices.length : 0,
    }));

    // Most active chats (top 5 by message count) with code-computed avgSentiment
    const mostActiveChats = [...chatStats.entries()]
      .sort((a, b) => b[1].messageCount - a[1].messageCount)
      .slice(0, 5)
      .map(([chatId, stats]) => {
        const chatLabels = stats.messageIndices.map((idx) => labels[idx]);
        const avgSentiment = chatLabels.length > 0
          ? Math.round(chatLabels.reduce((sum, l) => sum + this.sentimentLabelToScore(l), 0) / chatLabels.length)
          : 0;
        return {
          chatId,
          chatName: stats.chatName,
          messageCount: stats.messageCount,
          avgSentiment,
        };
      });

    // Relationship type counts: aggregate from per-chat assignments
    const validRelTypes = ['supportive', 'hostile', 'neutral', 'mixed', 'professional', 'personal'];
    const relCounts = new Map<string, number>();
    for (const r of llm.relationshipTypesByChat ?? []) {
      const t = validRelTypes.includes(r.type) ? r.type : 'neutral';
      relCounts.set(t, (relCounts.get(t) ?? 0) + 1);
    }
    const relationshipTypes = [...relCounts.entries()].map(([type, count]) => ({ type, count }));

    // Mood: trust LLM (qualitative judgement)
    const mood = llm.mood ?? { score: 0, primary: 'neutral', trend: 'stable' };

    return {
      mood,
      topics,
      sentiment,
      interactionPatterns: {
        totalChats,
        mostActiveChats,
        messageBalance,
        relationshipTypes,
      },
    };
  }

  /**
   * Validate the *raw* LLM response shape for user insights (pre-aggregation).
   * Counts are NOT validated here — they're computed in code regardless.
   */
  private validateUserInsightsLlmResult(
    data: {
      mood?: { score: number; primary: string; trend: string };
      topics?: Array<{ name: string; messageIndices: number[] }>;
      sentimentLabels?: Array<'positive' | 'neutral' | 'negative'>;
      relationshipTypesByChat?: Array<{ chatName: string; type: string }>;
    },
    expectedMessageCount: number,
  ): void {
    if (!data.mood || typeof data.mood.score !== 'number') {
      throw new Error('Invalid mood data in LLM response');
    }
    if (data.mood.score < -100 || data.mood.score > 100) {
      throw new Error(`Mood score out of range: ${data.mood.score}`);
    }
    if (!Array.isArray(data.topics)) {
      throw new Error('Topics must be an array in LLM response');
    }
    if (!Array.isArray(data.sentimentLabels)) {
      throw new Error('sentimentLabels must be an array in LLM response');
    }
    if (!Array.isArray(data.relationshipTypesByChat)) {
      throw new Error('relationshipTypesByChat must be an array in LLM response');
    }
    // Length mismatches are tolerated (padded in assembly), but flag big ones.
    if (data.sentimentLabels.length !== expectedMessageCount) {
      this.logger.warn(
        `[analyzeUserInsights] sentimentLabels length ${data.sentimentLabels.length} != expected ${expectedMessageCount}`,
      );
    }
  }

  // ============================================================================
  // Behavioral Pattern Analysis
  // ============================================================================

  /**
   * Analyze conversation for behavioral patterns concerning child safety
   * @param messages Array of messages with senderName, content, and timestamp
   * @param language User's language preference (e.g., 'English', 'Hebrew')
   * @param accountId Account ID to get API key for
   * @returns Behavioral analysis result with detected patterns and risk level
   */
  async analyzeBehavioralPatterns(
    messages: any[],
    language: string,
    accountId: string,
  ): Promise<BehavioralAnalysisResult> {
    if (!messages?.length || messages.length === 0) {
      throw new Error('Messages array required');
    }

    const recentMessages = messages.slice(-300);
    const conversationText = recentMessages
      .map((m) => {
        const sender = m.fromMe ? 'You' : m.senderName || 'Contact';
        return `[${sender}]: ${m.content || '[media]'}`;
      })
      .join('\n');

    const langCode = this.normalizeLanguageCode(language);
    const systemPrompt = this.promptGenerator.generateBehavioralAnalysisPrompt(langCode, recentMessages.length);

    // Behavioral analysis uses the stronger model (accuracy plan P1) — runs
    // are weekly/event-triggered, so volume is low while the stakes are high.
    const rawModel = this.configService.get<string>('OPENROUTER_BEHAVIORAL_MODEL')
      ?? this.configService.get<string>('OPENROUTER_TEXT_MODEL_PRIMARY')
      ?? 'magenli-behavioral';
    const model = this.openRouterClientService.resolveModel(rawModel);

    try {
      const client = await this.getClient(accountId);
      const completion = await this.withBudgetTracking(() =>
        createOpenRouterCompletion(client, {
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `Conversation:\n${conversationText}` },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.3,
          max_tokens: 2000,
          provider: OPENROUTER_PROVIDER_PREFERENCES,
        }),
      );

      const result = this.parseJsonResponse<any>(completion.choices[0]?.message?.content);
      return this.validateBehavioralAnalysisResult(result);
    } catch (error: any) {
      this.logger.error(`Failed to analyze behavioral patterns: ${error.message}`, error.stack);
      throw new Error(`Behavioral pattern analysis failed: ${error.message}`);
    }
  }

  private validateBehavioralAnalysisResult(data: any): BehavioralAnalysisResult {
    if (!Array.isArray(data.patterns)) {
      throw new Error('patterns must be an array');
    }

    const validPatterns = [
      'GROOMING', 'MANIPULATION', 'ESCALATION', 'ISOLATION',
      'CONTROLLING', 'EMOTIONAL_ABUSE', 'PEER_PRESSURE', 'INAPPROPRIATE_CONTACT',
    ];
    const validRiskLevels = ['none', 'low', 'medium', 'high', 'critical'];

    const patterns = data.patterns.map((p: any) => {
      if (!validPatterns.includes(p.pattern)) {
        throw new Error(`Invalid behavioral pattern: ${p.pattern}`);
      }
      const severity = Number(p.severity);
      if (isNaN(severity) || severity < 1 || severity > 10) {
        throw new Error(`Invalid severity: ${p.severity}. Must be 1-10`);
      }
      if (!p.summary || typeof p.summary !== 'string') {
        throw new Error('Each pattern must have a summary string');
      }
      // Filter evidence to only valid, non-empty strings
      const validEvidence = Array.isArray(p.evidence)
        ? p.evidence.filter((e: any) => typeof e === 'string' && e.trim().length > 0)
        : [];
      
      if (validEvidence.length === 0) {
        throw new Error('Each pattern must have at least one valid evidence quote (non-empty string)');
      }
      
      return {
        pattern: p.pattern,
        severity,
        summary: p.summary,
        evidence: validEvidence.slice(0, 5), // Limit to 5 evidence items
      };
    });

    if (!validRiskLevels.includes(data.overallRisk)) {
      throw new Error(`Invalid overallRisk: ${data.overallRisk}`);
    }

    return {
      patterns,
      overallRisk: data.overallRisk,
      safeConversation: Boolean(data.safeConversation),
      contactBehaviorSummary: data.contactBehaviorSummary || '',
    };
  }

  /**
   * Parse a JSON response from an LLM, tolerating markdown code-fence wrappers
   * (``` or ```json) that some models emit despite a `response_format: json_object` request.
   * Throws on null/empty content or malformed JSON.
   */
  private parseJsonResponse<T = any>(content: string | null | undefined): T {
    if (!content) {
      throw new Error('Empty response content from LLM');
    }
    let cleaned = content.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.replace(/^```json\s*\n?/, '').replace(/\n?```\s*$/, '');
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```\s*\n?/, '').replace(/\n?```\s*$/, '');
    }
    return JSON.parse(cleaned.trim()) as T;
  }
}
