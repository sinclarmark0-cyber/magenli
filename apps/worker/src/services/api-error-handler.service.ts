import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HarmCategory } from '../shared/prisma-types';

export interface AnalysisResult {
  category: HarmCategory | null;
  confidence: number;
  reasoning: string;
}

export interface ContentFilterResult {
  isContentFilterError: boolean;
  detectionResult?: AnalysisResult;
}

/**
 * Finish reasons that indicate the provider's safety system refused the content.
 * OpenRouter normalizes Gemini blocks (PROHIBITED_CONTENT / SAFETY) to
 * 'content_filter', though Gemini-native reasons can also surface.
 */
const SAFETY_FINISH_REASONS = new Set(['content_filter', 'prohibited_content', 'safety']);

/**
 * Shared service for handling OpenRouter API errors
 * Centralizes error parsing and content filter mapping
 */
@Injectable()
export class ApiErrorHandlerService {
  private readonly logger = new Logger(ApiErrorHandlerService.name);
  private readonly apiLabel = 'OpenRouter';

  constructor(private configService: ConfigService) {}

  /**
   * Log error cause chain for debugging nested errors
   */
  logErrorCauseChain(prefix: string, err: any) {
    let current: any = err;
    for (let depth = 0; depth < 6 && current; depth++) {
      const name = current?.name ?? 'Error';
      const code = current?.code ? ` code=${current.code}` : '';
      const message = current?.message ?? String(current);
      this.logger.error(`${prefix} [${depth}] ${name}${code}: ${message}`);
      current = current?.cause;
    }
  }

  /**
   * Handle API error and return either a detection result or throw
   * @param apiError The error from the API call
   * @param model The model that was being called
   * @returns AnalysisResult if content was filtered, otherwise throws
   */
  handleApiError(apiError: any, model: string): AnalysisResult {
    let errorDetails = apiError.message || 'Unknown API error';

    // Check for authentication errors (401)
    if (apiError.status === 401 || apiError.code === 401) {
      errorDetails = apiError.error?.message || apiError.message || 'Authentication failed';
      this.logger.error(`${this.apiLabel} authentication failed (401) for model ${model}: ${errorDetails}`);

      this.logger.error(`This usually means:`);
      this.logger.error(`  1. The OPENROUTER_API_KEY is invalid or expired`);
      this.logger.error(`  2. The API key doesn't have access to the requested model (${model})`);
      this.logger.error(`Please verify your OpenRouter API key is valid.`);
      throw new Error(`${this.apiLabel} authentication failed for ${model}: ${errorDetails}. Check OPENROUTER_API_KEY.`);
    }

    // Try to handle Azure content filter errors
    const contentFilterResult = this.parseAzureContentFilter(apiError, model);
    if (contentFilterResult.isContentFilterError && contentFilterResult.detectionResult) {
      return contentFilterResult.detectionResult;
    }

    // Check for content filter errors from error message patterns
    const messageFilterResult = this.checkContentFilterFromMessage(errorDetails, apiError.status);
    if (messageFilterResult) {
      return messageFilterResult;
    }

    // Log detailed error information for non-content-filter errors
    this.logDetailedError(apiError, errorDetails);

    // Re-throw with more context
    throw new Error(`${this.apiLabel} API error (${apiError.status || 'unknown'}): ${errorDetails}`);
  }

  /**
   * Parse Azure content filter response and map to harm categories
   */
  private parseAzureContentFilter(apiError: any, model: string): ContentFilterResult {
    if (!apiError.error?.metadata?.raw) {
      return { isContentFilterError: false };
    }

    try {
      const rawError = JSON.parse(apiError.error.metadata.raw);
      if (!rawError.error?.message) {
        return { isContentFilterError: false };
      }

      const errorMessage = rawError.error.message;

      // Check if it's a content filter error
      if (rawError.error.code !== 'content_filter' && !errorMessage.includes('content management policy')) {
        return { isContentFilterError: false };
      }

      // Extract content filter results
      const filterResults = rawError.error.content_filter_result || rawError.error.innererror?.content_filter_result;

      const mappedResult = this.mapFilterResultsToCategory(filterResults);

      if (mappedResult) {
        this.logger.warn(`Azure content filter blocked content on ${model} - treating as harmful: ${mappedResult.category}`);
        this.logger.debug(`Filter details: ${JSON.stringify(filterResults)}`);
        return {
          isContentFilterError: true,
          detectionResult: mappedResult,
        };
      }

      // Content filter triggered but couldn't determine category
      this.logger.warn(`Content filter triggered on ${model} but couldn't map to category. Treating as harmful.`);
      this.logger.debug(`Filter results: ${JSON.stringify(filterResults)}`);
      return {
        isContentFilterError: true,
        detectionResult: {
          category: HarmCategory.THREATS_VIOLENCE,
          confidence: 90,
          reasoning: `Content blocked by Azure OpenAI content filter. Azure's content management policy detected harmful content.`,
        },
      };
    } catch (parseError) {
      this.logger.debug(`Failed to parse Azure error: ${parseError}`);
      return { isContentFilterError: false };
    }
  }

  /**
   * Map Azure filter results to our HarmCategory
   */
  private mapFilterResultsToCategory(filterResults: any): AnalysisResult | null {
    if (!filterResults) {
      return null;
    }

    // Priority order: violence > sexual > self_harm > hate > jailbreak
    if (filterResults.violence?.filtered) {
      return {
        category: HarmCategory.THREATS_VIOLENCE,
        confidence: 95,
        reasoning: `Content blocked due to violence filter (severity: ${filterResults.violence.severity || 'unknown'})`,
      };
    }

    if (filterResults.sexual?.filtered) {
      return {
        category: HarmCategory.SEXUAL_CONTENT,
        confidence: 95,
        reasoning: `Content blocked due to sexual content filter (severity: ${filterResults.sexual.severity || 'unknown'})`,
      };
    }

    if (filterResults.self_harm?.filtered) {
      return {
        category: HarmCategory.SELF_HARM,
        confidence: 95,
        reasoning: `Content blocked due to self-harm filter (severity: ${filterResults.self_harm.severity || 'unknown'})`,
      };
    }

    if (filterResults.hate?.filtered) {
      return {
        category: HarmCategory.HATE_SPEECH,
        confidence: 95,
        reasoning: `Content blocked due to hate speech filter (severity: ${filterResults.hate.severity || 'unknown'})`,
      };
    }

    if (filterResults.jailbreak?.detected || filterResults.jailbreak?.filtered) {
      return {
        category: HarmCategory.HARASSMENT,
        confidence: 95,
        reasoning: `Content blocked due to jailbreak attempt detection`,
      };
    }

    // Check for any filtered content
    const anyFiltered = Object.values(filterResults).some((result: any) =>
      result?.filtered === true || result?.detected === true
    );

    if (anyFiltered) {
      return {
        category: HarmCategory.THREATS_VIOLENCE,
        confidence: 90,
        reasoning: `Content blocked by Azure OpenAI content filter. Filter results: ${JSON.stringify(filterResults)}`,
      };
    }

    return null;
  }

  /**
   * Check for content filter errors from error message patterns
   */
  private checkContentFilterFromMessage(errorDetails: string, status?: number): AnalysisResult | null {
    const errorMessageLower = errorDetails.toLowerCase();

    if (errorMessageLower.includes('content filter') ||
        errorMessageLower.includes('content management policy') ||
        errorMessageLower.includes('responsibleai') ||
        this.matchesSafetyBlockPattern(errorMessageLower) ||
        (status === 400 && errorMessageLower.includes('filtered'))) {
      this.logger.warn(`Content filter detected from error message. Treating as harmful content.`);

      return {
        category: HarmCategory.THREATS_VIOLENCE,
        confidence: 90,
        reasoning: `Content blocked by Azure OpenAI content filter: ${errorDetails}`,
      };
    }

    return null;
  }

  /**
   * Whether an error/log message looks like a provider safety block
   * (Gemini PROHIBITED_CONTENT, OpenAI-compatible content_filter, etc.)
   */
  private matchesSafetyBlockPattern(messageLower: string): boolean {
    return messageLower.includes('content_filter') ||
      messageLower.includes('prohibited_content') ||
      messageLower.includes('prohibited content');
  }

  /**
   * Detect a provider safety block on a SUCCESSFUL (HTTP 200) completion.
   * Gemini blocks surface this way via OpenRouter rather than as a
   * thrown error: an empty choices array, a safety finish_reason with empty
   * content, or an embedded error object on the response body.
   *
   * Mirrors the Azure content_filter policy: a provider refusal is treated as
   * harmful content (this is a child-safety product — a blocked video is
   * exactly the content we must not silently skip).
   *
   * @returns AnalysisResult when blocked, null for a normal completion
   */
  detectSafetyBlockFromCompletion(completion: any, model: string): AnalysisResult | null {
    if (!completion) {
      return null;
    }

    const choices = Array.isArray(completion.choices) ? completion.choices : [];
    const finishReason = String(choices[0]?.finish_reason ?? '').toLowerCase();
    const embeddedErrorMessage = String(completion.error?.message ?? '');

    const blocked =
      SAFETY_FINISH_REASONS.has(finishReason) ||
      choices.length === 0 ||
      this.matchesSafetyBlockPattern(embeddedErrorMessage.toLowerCase());

    if (!blocked) {
      return null;
    }

    const detail = finishReason || embeddedErrorMessage || 'no candidates returned';
    this.logger.warn(
      `Provider safety block on ${model} (${detail}) - treating as harmful content`,
    );

    return {
      category: HarmCategory.THREATS_VIOLENCE,
      // 95 matches the Azure filter-mapped confidences and sits above the
      // default escalation band (<=90), so a blocked call is not re-sent to
      // the escalation model only to be blocked again.
      confidence: 95,
      reasoning:
        `Content blocked by the AI provider's safety system (${detail}). ` +
        `The provider refused to analyze it, which strongly indicates policy-violating content.`,
    };
  }

  /**
   * Log detailed error information
   */
  private logDetailedError(apiError: any, errorDetails: string) {
    this.logger.error(`OpenAI API call failed: ${apiError.message}`);

    if (apiError?.name) {
      this.logger.error(`OpenAI error type: ${apiError.name}`);
    }

    if (apiError?.cause) {
      this.logErrorCauseChain('OpenAI error cause chain', apiError);
      if (apiError?.cause?.stack) {
        this.logger.debug(`OpenAI root cause stack: ${apiError.cause.stack}`);
      }
    }

    if (apiError.status) {
      this.logger.error(`API Status: ${apiError.status}`);
    }

    if (apiError.response) {
      this.logger.error(`API Response: ${JSON.stringify(apiError.response.data || apiError.response)}`);
    }

    if (apiError.error) {
      this.logger.error(`API Error: ${JSON.stringify(apiError.error)}`);
    }

    if (apiError.code) {
      this.logger.error(`API Error Code: ${apiError.code}`);
    }
  }
}
