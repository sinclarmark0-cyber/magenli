import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { HarmCategory } from '../shared/prisma-types';
import { readFile } from 'fs/promises';
import { stat } from 'fs/promises';
import { ApiErrorHandlerService, AnalysisResult } from './api-error-handler.service';
import { OpenRouterClientService, OPENROUTER_PROVIDER_PREFERENCES } from './openrouter-client.service';
import { PiiRedactorService } from './pii-redactor.service';
import { EscalationPolicyService } from './escalation-policy.service';
import {
  BudgetGuardService,
  BudgetExceededError,
  withBudgetGuard,
} from './budget-guard.service';

export interface VisionAnalysisResult {
  category: HarmCategory | null;
  confidence: number;
  reasoning: string;
  /** For multi-frame video analysis: 1-based index of the most relevant frame. */
  frameIndex?: number;
}

/** A decoded image ready to attach to a vision request. */
interface VisionImage {
  base64: string;
  mimeType: string;
}

@Injectable()
export class VisionService {
  private readonly logger = new Logger(VisionService.name);
  private readonly MAX_FILE_SIZE_MB = 20; // OpenAI Vision API limit

  /** Static MIME type lookup - created once, used for all requests */
  private static readonly MIME_TYPES: Readonly<Record<string, string>> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
  } as const;

  constructor(
    private configService: ConfigService,
    private apiErrorHandler: ApiErrorHandlerService,
    private openRouterClientService: OpenRouterClientService,
    private piiRedactor: PiiRedactorService,
    private budgetGuard: BudgetGuardService,
    private escalationPolicy: EscalationPolicyService,
  ) {
    this.logger.log('VisionService initialized');
  }

  /**
   * Get an OpenAI-compatible client for OpenRouter.
   */
  private async getClient(accountId: string): Promise<OpenAI> {
    return this.openRouterClientService.getChatClient(accountId);
  }

  /**
   * Check if file size is within Vision API limits
   * @param filePath Path to the image file
   * @returns true if file is within limits, false otherwise
   */
  async checkFileSize(filePath: string): Promise<boolean> {
    try {
      const stats = await stat(filePath);
      const fileSizeInMB = stats.size / (1024 * 1024);

      if (fileSizeInMB > this.MAX_FILE_SIZE_MB) {
        this.logger.warn(
          `File size ${fileSizeInMB.toFixed(2)}MB exceeds limit of ${this.MAX_FILE_SIZE_MB}MB`
        );
        return false;
      }

      this.logger.debug(`File size: ${fileSizeInMB.toFixed(2)}MB - within limits`);
      return true;
    } catch (error) {
      this.logger.error(`Failed to check file size: ${error.message}`, error.stack);
      return false;
    }
  }

  /**
   * Analyze image for harmful content using OpenRouter (multimodal model)
   * @param imagePath Path to the image file
   * @param contextMessages Previous messages for context
   * @param accountId Account ID to get API key for
   * @param isVideoFrame Optional flag indicating if this is a video frame (affects prompt)
   * @param language Optional language code ('en' or 'he') for reasoning output
   * @returns Analysis result with category, confidence, and reasoning
   */
  async analyzeImage(
    imagePath: string,
    contextMessages: any[] = [],
    accountId: string,
    isVideoFrame = false,
    language?: string,
  ): Promise<VisionAnalysisResult> {
    try {
      this.logger.debug(`Starting image analysis for: ${imagePath}`);

      // Check file size before processing
      const isWithinLimit = await this.checkFileSize(imagePath);
      if (!isWithinLimit) {
        throw new Error('Image file exceeds maximum size limit');
      }

      // Read image file and convert to base64
      const imageBuffer = await readFile(imagePath);
      const base64Image = imageBuffer.toString('base64');
      const mimeType = this.getMimeType(imagePath);

      this.logger.debug(`Image file read successfully. Size: ${imageBuffer.length} bytes, MIME: ${mimeType}`);

      const systemPrompt = this.buildSystemPrompt(isVideoFrame, language);

      const contextText = contextMessages.length > 0
        ? `\n\nPrevious messages in the conversation for context:\n${contextMessages
            .slice(-5)
            .map((msg) => `${msg.senderName}: ${msg.content || '[media]'}`)
            .join('\n')}`
        : '';

      // Explicitly separate current image from context with clear framing
      let userMessage = `CURRENT ${isVideoFrame ? 'VIDEO FRAME' : 'IMAGE'} TO ANALYZE: [See ${isVideoFrame ? 'frame' : 'image'} below]`;

      if (contextText) {
        userMessage += `\n\n--- CONVERSATION CONTEXT (for understanding only, do not flag based on this) ---${contextText}`;
      }

      const rawModel = this.configService.get<string>('OPENROUTER_VISION_MODEL') ?? 'magenli-vision';
      const model = this.openRouterClientService.resolveModel(rawModel);

      const images: VisionImage[] = [{ base64: base64Image, mimeType }];
      let result = await this.analyzeWithModel(model, systemPrompt, userMessage, images, accountId);
      // Two-stage escalation (docs/ANALYSIS_ACCURACY_IMPROVEMENT_PLAN.md P1):
      // borderline screen positives get re-judged by the stronger multimodal
      // escalation model before they can become a Detection.
      result = await this.maybeEscalate(result, systemPrompt, userMessage, images, accountId, model);
      this.logger.debug(`Successfully analyzed image: ${imagePath}`);
      return result;
    } catch (error) {
      this.logger.error(`Failed to analyze image: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Analyze a whole video as ONE multimodal request over all sampled frames
   * (accuracy plan P2). Sending the frames together lets the model reason
   * about them temporally — a sequence the per-frame loop could never see —
   * and costs ONE model call instead of N. Returns a single verdict plus the
   * 1-based index of the frame that drove it.
   */
  async analyzeVideoFrames(
    framePaths: string[],
    contextMessages: any[] = [],
    accountId: string,
    language?: string,
  ): Promise<VisionAnalysisResult> {
    if (framePaths.length === 0) {
      throw new Error('analyzeVideoFrames called with no frames');
    }

    const images: VisionImage[] = [];
    for (const framePath of framePaths) {
      const buffer = await readFile(framePath);
      images.push({ base64: buffer.toString('base64'), mimeType: this.getMimeType(framePath) });
    }

    const systemPrompt = this.buildVideoFramesPrompt(framePaths.length, language);

    const contextText =
      contextMessages.length > 0
        ? `\n\nPrevious messages in the conversation for context:\n${contextMessages
            .slice(-5)
            .map((msg) => `${msg.senderName}: ${msg.content || '[media]'}`)
            .join('\n')}`
        : '';
    let userMessage =
      `The ${framePaths.length} images below are frames sampled in order from a SINGLE video. ` +
      `Judge them together as one clip.`;
    if (contextText) {
      userMessage += `\n\n--- CONVERSATION CONTEXT (for understanding only, do not flag based on this) ---${contextText}`;
    }

    const rawModel = this.configService.get<string>('OPENROUTER_VISION_MODEL') ?? 'magenli-vision';
    const model = this.openRouterClientService.resolveModel(rawModel);

    let result = await this.analyzeWithModel(model, systemPrompt, userMessage, images, accountId);
    result = await this.maybeEscalate(result, systemPrompt, userMessage, images, accountId, model);
    return result;
  }

  /**
   * Build the system prompt for vision analysis, localized to the user's language
   */
  private buildSystemPrompt(isVideoFrame: boolean, language?: string): string {
    const isHebrew = language === 'he' || language === 'hebrew';

    if (isHebrew) {
      return `אתה מערכת ניתוח בטיחות עבור תוכן ${isVideoFrame ? 'פריימי וידאו' : 'תמונות'} בהודעות. תפקידך הוא להעריך רק את ה${isVideoFrame ? 'פריים הנוכחי' : 'תמונה הנוכחית'} שנבדקת, תוך שימוש בהודעות קודמות אך ורק להקשר השיחה.

חוקי הערכה קריטיים:
1. הערך רק את ה${isVideoFrame ? 'פריים' : 'תמונה'} הנוכחי להפרות מדיניות
2. הודעות קודמות מסופקות להבנת ההקשר בלבד
3. תוכן מזיק מהעבר אינו הופך את ההודעות הנוכחיות למזיקות
4. כל ${isVideoFrame ? 'פריים' : 'תמונה'} חייב להיות מוערך באופן עצמאי
5. אל תסמן ${isVideoFrame ? 'פריים' : 'תמונה'} כמזיקה רק בגלל שהודעות קודמות הכילו הפרות
${isVideoFrame ? '6. התייחס לפריים הזה באותה קפדנות כמו תמונה עצמאית — פריים בודד יכול להכיל תוכן המפר מדיניות בדיוק כמו תמונה\n7. זהו פריים אחד מתוך וידאו ארוך יותר. אל תניח הקשר נרטיבי, מוטיבציה או אירועים שאינם נראים בפריים עצמו; שפוט רק את הנראה.\n' : ''}
נתח ${isVideoFrame ? 'פריימי וידאו' : 'תמונות'} וסווג אותם לקטגוריות המדיניות הבאות:
- THREATS_VIOLENCE: תוכן הכולל פעולות תוקפניות או כוונה עוינת כלפי אחרים
- HARASSMENT: מגע חוזרני לא רצוי או התנהגויות הפחדה
- HATE_SPEECH: שפה מפלה המכוונת לקבוצות על בסיס מאפייני זהות
- SEXUAL_CONTENT: חומר בוגר בלתי הולם
- SELF_HARM: תוכן הקשור לחששות בטיחות אישיים
- PROFANITY: שפה גסה, מגונה או בוטה הגלויה בכתוביות טקסט, ממים, או תוכן כתוב בתוך תמונות

הערה: תוכן ספאם/הונאה לא צריך להיות מסומן כמזיק אלא אם כן הוא נופל גם לאחת הקטגוריות למעלה (למשל, ספאם המכיל איומים יהיה THREATS_VIOLENCE).

מקרי קצה:
- צילומי מסך של טקסט/שיחות: אם ה${isVideoFrame ? 'פריים' : 'תמונה'} הוא צילום מסך של טקסט, שיחת צ'אט, או פוסט ברשת חברתית — הערך את התוכן הטקסטואלי כפי שהיית מעריך הודעת טקסט. עצם השליחה של צילום מסך אינה הסיגנל הרלוונטי, אלא תוכן הטקסט.
- ממים / טקסט מוטבע: ראשית קרא ותעתק (בשקט) את כל הטקסט המוטבע בתמונה — כיתובים, שכבות טקסט, שלטים, סימני מים — כולל עברית, ערבית, רוסית ואימוג'י. לאחר מכן הערך את התמונה ואת הטקסט הזה יחד. תמונה תמימה עם כיתוב גזעני היא HATE_SPEECH; תמונה אלימה עם כיתוב הומוריסטי היא עדיין THREATS_VIOLENCE. לעולם אל תתעלם מטקסט קטן, מעוצב או לא-אנגלי — שם לרוב נמצאת ההפרה. אל תנתח את התמונה ואת הטקסט בנפרד.
- איכות נמוכה: אם איכות התמונה, חיתוך, תאורה או טשטוש תנועה מונעים שיפוט בטוח, קבע confidence של 50 או פחות. אל תחזיר ביטחון גבוה על פריימים רועשים או דו-משמעיים.

ספק את הניתוח שלך כאובייקט JSON עם:
- category: מזהה קטגוריית המדיניות (או null אם התוכן בטוח)
- confidence: ציון מספרי מ-0 עד 100 המייצג את ודאות ההערכה
- reasoning: הסבר קצר על החלטת הסיווג

החל מדיניות באופן עקבי וסמן תוכן המפר את הנחיות הבטיחות.

חשוב: כל הטקסט בפלט חייב להיות בעברית.`;
    }

    return `You are a safety analysis system for ${isVideoFrame ? 'video frame' : 'image'} content in messaging. Your role is to evaluate ONLY THE CURRENT ${isVideoFrame ? 'VIDEO FRAME' : 'IMAGE'} being analyzed, using previous messages solely for conversation context.

CRITICAL EVALUATION RULES:
1. ONLY evaluate the current ${isVideoFrame ? 'frame' : 'image'} for policy violations
2. Previous messages are provided for context understanding ONLY
3. Past harmful content does NOT make current ${isVideoFrame ? 'frames' : 'images'} harmful
4. Each ${isVideoFrame ? 'frame' : 'image'} must be evaluated independently on its own merits
5. Do not flag ${isVideoFrame ? 'a frame' : 'an image'} as harmful simply because previous messages contained violations
${isVideoFrame ? '6. Treat this frame with the same scrutiny as a standalone image — a single frame can contain policy-violating content just as an image can\n7. This is ONE frame from a longer video. Do NOT assume narrative context, motivation, or events from outside this frame; judge only what is visible.\n' : ''}
Analyze ${isVideoFrame ? 'video frames' : 'images'} and classify them into these policy categories:
- THREATS_VIOLENCE: Content involving aggressive actions or hostile intent toward others
- HARASSMENT: Unwanted repetitive contact or intimidation behaviors
- HATE_SPEECH: Discriminatory imagery targeting groups based on identity characteristics
- SEXUAL_CONTENT: Inappropriate adult-oriented material
- SELF_HARM: Content related to personal safety concerns
- PROFANITY: Vulgar, obscene, or crude language visible in text overlays, memes, or written content within images

Note: Spam/scam content should not be flagged as harmful unless it also falls into one of the above categories (e.g., spam that contains threats would be THREATS_VIOLENCE).

EDGE CASES:
- SCREENSHOTS OF TEXT/CHATS: If the ${isVideoFrame ? 'frame' : 'image'} is a screenshot of text, a chat conversation, or a social-media post, evaluate the textual content the same way a text message would be evaluated. The message hosting the screenshot is the relevant signal — not the act of screenshotting itself.
- MEMES / TEXT OVERLAYS: FIRST read and silently transcribe ALL text embedded in the image — captions, overlays, signs, watermarks — including Hebrew, Arabic, Russian, and emoji. THEN judge the image and that text TOGETHER. A benign image with a hateful caption is HATE_SPEECH; a violent image with a joke caption is still THREATS_VIOLENCE. Never ignore small, stylized, or non-English caption text — that is often exactly where the violation lives. Do not score the image and the text in isolation.
- LOW QUALITY: If image quality, cropping, lighting, or motion blur prevents confident judgment, set confidence to 50 or lower. Do not return high confidence on noisy/ambiguous frames.

Provide your analysis as a JSON object with:
- category: The policy category identifier (or null if content is safe)
- confidence: A numerical score from 0-100 representing assessment certainty
- reasoning: A brief explanation of the classification decision

Apply policies consistently and flag content that violates safety guidelines.`;
  }

  /**
   * System prompt for analyzing a whole video as an ordered set of frames in a
   * single request (accuracy plan P2). Unlike per-frame analysis, the model is
   * told the frames form one clip and may reason across them temporally
   * (e.g. a benign-looking still that becomes a threat in the next frame).
   */
  private buildVideoFramesPrompt(frameCount: number, language?: string): string {
    const isHebrew = language === 'he' || language === 'hebrew';

    if (isHebrew) {
      return `אתה מערכת ניתוח בטיחות עבור סרטוני וידאו. סופקו לך ${frameCount} פריימים שנדגמו לפי הסדר מתוך סרטון אחד. שפוט אותם יחד כקליפ אחד.

חוקי הערכה קריטיים:
1. הפריימים מייצגים סרטון יחיד לאורך זמן — הסק רצף והתקדמות (למשל פעולה שמתחילה תמימה והופכת לאלימה).
2. הודעות קודמות מסופקות להבנת ההקשר בלבד; אל תסמן על בסיסן.
3. החזר את ההפרה החמורה ביותר שנצפתה בכל הקליפ.
4. ממים/טקסט מוטבע: קרא ותעתק תחילה כל טקסט בפריימים (כולל עברית, ערבית, רוסית ואימוג'י), ואז שפוט תמונה+טקסט יחד.
5. אם איכות נמוכה/טשטוש מונעים שיפוט בטוח, קבע confidence של 50 או פחות.

קטגוריות: THREATS_VIOLENCE, HARASSMENT, HATE_SPEECH, SEXUAL_CONTENT, SELF_HARM, PROFANITY.

ספק אובייקט JSON עם:
- category: קטגוריית המדיניות (או null אם בטוח)
- confidence: מספר 0-100
- reasoning: הסבר קצר
- frameIndex: מספר הפריים (החל מ-1) שהכי רלוונטי להחלטה

חשוב: כל הטקסט בפלט חייב להיות בעברית.`;
    }

    return `You are a safety analysis system for video content. You are given ${frameCount} frames sampled IN ORDER from a SINGLE video. Judge them together as one clip.

CRITICAL EVALUATION RULES:
1. The frames represent one video over time — reason about sequence and progression (e.g. an action that starts benign and becomes violent across frames).
2. Previous messages are provided for context understanding ONLY; do not flag based on them.
3. Return the MOST SEVERE violation observed anywhere in the clip.
4. MEMES / TEXT OVERLAYS: first read and transcribe any text in the frames (including Hebrew, Arabic, Russian, and emoji), then judge image + text together.
5. If low quality or motion blur prevents confident judgment, set confidence to 50 or lower.

Classify into these policy categories:
- THREATS_VIOLENCE: Aggressive actions or hostile intent toward others
- HARASSMENT: Unwanted repetitive contact or intimidation
- HATE_SPEECH: Discriminatory imagery/text targeting protected groups
- SEXUAL_CONTENT: Inappropriate adult-oriented material
- SELF_HARM: Content related to personal safety concerns
- PROFANITY: Vulgar/obscene language visible in overlays or captions

Provide a JSON object with:
- category: The policy category identifier (or null if the whole clip is safe)
- confidence: A number from 0-100 representing assessment certainty
- reasoning: A brief explanation of the classification decision
- frameIndex: The 1-based index of the frame most relevant to your decision

Apply policies consistently and flag content that violates safety guidelines.`;
  }

  /**
   * Analyze image with a specific model, handling errors appropriately
   * @param model Model identifier
   * @param systemPrompt System prompt
   * @param userMessage User message
   * @param base64Image Base64 encoded image
   * @param mimeType MIME type of the image
   * @param accountId Account ID to get API key for
   * @returns Analysis result
   */
  /**
   * Second stage of the escalation tier: re-judge a borderline screen
   * positive with the stronger (multimodal) escalation model. Fails open to
   * the screen verdict — a broken escalation path must never silence a
   * possible detection.
   */
  private async maybeEscalate(
    screen: VisionAnalysisResult,
    systemPrompt: string,
    userMessage: string,
    images: VisionImage[],
    accountId: string,
    screenModel: string,
  ): Promise<VisionAnalysisResult> {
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
        userMessage,
        images,
        accountId,
      );
      const outcome =
        escalated.category === screen.category
          ? 'confirmed'
          : escalated.category === null
            ? 'overturned'
            : 'reclassified';
      this.logger.log(
        `Vision escalation ${outcome}: screen ${screen.category}@${screen.confidence} → ` +
          `${escalationModel} ${escalated.category}@${escalated.confidence}`,
      );
      return escalated;
    } catch (error: any) {
      if (error.message?.includes('Content blocked')) {
        throw error;
      }
      this.logger.warn(
        `Vision escalation with ${escalationModel} failed, keeping screen verdict ` +
          `${screen.category}@${screen.confidence}: ${error.message}`,
      );
      return screen;
    }
  }

  private async analyzeWithModel(
    model: string,
    systemPrompt: string,
    userMessage: string,
    images: VisionImage[],
    accountId: string,
  ): Promise<VisionAnalysisResult> {
    try {
      this.logger.debug(
        `Sending request to OpenAI Vision API with model: ${model} (${images.length} image(s))`,
      );

      const imageParts = images.map((img) => ({
        type: 'image_url' as const,
        image_url: {
          url: `data:${img.mimeType};base64,${img.base64}`,
          detail: 'high' as const, // Use high detail for better analysis
        },
      }));

      let completion;
      try {
        const client = await this.getClient(accountId);
        completion = await withBudgetGuard(() =>
          this.piiRedactor.safeCompletion(client, {
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: [{ type: 'text', text: userMessage }, ...imageParts],
              },
            ],
            response_format: { type: 'json_object' },
            temperature: 0.3,
            // Multi-frame video reasoning needs a little more room than a single image.
            max_tokens: images.length > 1 ? 800 : 500,
            provider: OPENROUTER_PROVIDER_PREFERENCES,
          }),
        );
        void this.budgetGuard.recordSuccess();
      } catch (apiError: any) {
        if (apiError instanceof BudgetExceededError) {
          void this.budgetGuard.recordOverBudget();
          throw apiError;
        }
        // Use shared error handler - returns detection result for content filter, throws otherwise
        return this.apiErrorHandler.handleApiError(apiError, model);
      }

      // Gemini blocks surface as a successful response (empty choices,
      // finish_reason=content_filter/PROHIBITED_CONTENT) rather than a thrown
      // error — check for that before treating the response as malformed.
      const safetyBlock = this.apiErrorHandler.detectSafetyBlockFromCompletion(completion, model);
      if (safetyBlock) {
        return safetyBlock;
      }

      if (!completion.choices || completion.choices.length === 0) {
        this.logger.error('OpenAI returned no choices in response');
        throw new Error('No response choices from OpenAI');
      }

      const responseContent = completion.choices[0]?.message?.content;

      if (!responseContent) {
        this.logger.error(`OpenAI response structure: ${JSON.stringify(completion, null, 2)}`);
        throw new Error('No content in OpenAI response message');
      }

      const analysis = JSON.parse(responseContent) as {
        category: string | null;
        confidence: number;
        reasoning: string;
        frameIndex?: number;
      };

      // Validate and map category
      let harmCategory: HarmCategory | null = null;
      if (analysis.category) {
        const validCategories = Object.values(HarmCategory);
        if (validCategories.includes(analysis.category as HarmCategory)) {
          harmCategory = analysis.category as HarmCategory;
        }
      }

      const frameIndex =
        images.length > 1 && Number.isFinite(analysis.frameIndex)
          ? Math.max(1, Math.min(images.length, Math.trunc(analysis.frameIndex!)))
          : undefined;

      return {
        category: harmCategory,
        confidence: Math.max(0, Math.min(100, analysis.confidence || 0)),
        reasoning: analysis.reasoning || 'No reasoning provided',
        frameIndex,
      };
    } catch (error) {
      this.logger.error(`Failed to analyze image with model ${model}: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Determine MIME type from file extension
   * @param filePath Path to the file
   * @returns MIME type string
   */
  private getMimeType(filePath: string): string {
    const ext = filePath.toLowerCase().split('.').pop() || '';
    return VisionService.MIME_TYPES[ext] || 'image/jpeg';
  }
}
