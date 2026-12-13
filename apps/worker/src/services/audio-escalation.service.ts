import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFile, stat } from 'node:fs/promises';
import { HarmCategory } from '../shared/prisma-types';
import { AnalysisResult } from './api-error-handler.service';
import { OpenRouterClientService } from './openrouter-client.service';
import { EscalationPolicyService } from './escalation-policy.service';
import {
  BudgetGuardService,
  BudgetExceededError,
  withBudgetGuard,
} from './budget-guard.service';

const DEFAULT_MAX_MB = 10;

/** OpenRouter-supported audio input formats keyed by file extension. */
const FORMAT_BY_EXT: Readonly<Record<string, string>> = {
  ogg: 'ogg',
  oga: 'ogg',
  opus: 'ogg',
  mp3: 'mp3',
  wav: 'wav',
  m4a: 'm4a',
  aac: 'aac',
  flac: 'flac',
  webm: 'webm',
};

/**
 * Voice tone escalation (accuracy plan P2).
 *
 * The screen path transcribes voice notes (Soniox) then runs text harm
 * analysis — which loses everything the WORDS don't carry: crying, screaming,
 * fear, aggression, sarcasm. When a transcript verdict is borderline, this
 * service re-judges the RAW AUDIO with an audio-native model so tone is back
 * in scope. Sends the audio only (not the transcript) — the audio-native
 * model transcribes internally, and not echoing the transcript keeps PII off
 * the wire beyond the audio itself.
 *
 * OFF by default (ANALYSIS_AUDIO_ESCALATION_MODEL unset). OpenRouter lists OGG
 * among supported audio input formats, so WhatsApp opus voice notes need no
 * transcode — but provider/model audio support should be validated before
 * enabling on the fleet. Fails OPEN to the transcript verdict on any error.
 */
@Injectable()
export class AudioEscalationService {
  private readonly logger = new Logger(AudioEscalationService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly openRouterClientService: OpenRouterClientService,
    private readonly escalationPolicy: EscalationPolicyService,
    private readonly budgetGuard: BudgetGuardService,
  ) {}

  async maybeEscalate(
    screen: AnalysisResult,
    audioPath: string,
    accountId: string,
    language?: string,
  ): Promise<AnalysisResult> {
    if (!this.escalationPolicy.shouldEscalateAudio(screen.category, screen.confidence)) {
      return screen;
    }

    // Size cap — base64 of a large file is a transient RAM spike on the 1 GB
    // family box. Above the cap, trust the transcript verdict.
    const maxBytes =
      Number(this.configService.get<number>('ANALYSIS_AUDIO_ESCALATION_MAX_MB') ?? DEFAULT_MAX_MB) *
      1024 *
      1024;
    let fileSize: number;
    try {
      fileSize = (await stat(audioPath)).size;
    } catch {
      return screen;
    }
    if (fileSize > maxBytes) {
      this.logger.warn(
        `Audio escalation skipped: file ${(fileSize / 1024 / 1024).toFixed(1)}MB over cap; keeping transcript verdict`,
      );
      return screen;
    }

    const model = this.openRouterClientService.resolveModel(
      this.escalationPolicy.getAudioModel()!,
    );
    const format = this.formatFor(audioPath);

    try {
      const base64 = (await readFile(audioPath)).toString('base64');
      const client = await this.openRouterClientService.getChatClient(accountId);
      const completion = (await withBudgetGuard(() =>
        client.chat.completions.create({
          model,
          messages: [
            { role: 'system', content: this.buildPrompt(language) },
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Analyze this voice message. Judge using BOTH the spoken words and the vocal tone.',
                },
                // OpenRouter audio input: raw base64 (NOT a data: URI) + format.
                // OpenAI SDK types only allow wav|mp3 here, so cast.
                {
                  type: 'input_audio',
                  input_audio: { data: base64, format },
                } as any,
              ],
            },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.3,
          max_tokens: 500,
        } as any),
      )) as any;
      void this.budgetGuard.recordSuccess();

      const escalated = this.parse(completion);
      if (!escalated) {
        return screen;
      }
      const outcome =
        escalated.category === screen.category
          ? 'confirmed'
          : escalated.category === null
            ? 'overturned'
            : 'reclassified';
      this.logger.log(
        `Audio escalation ${outcome}: transcript ${screen.category}@${screen.confidence} → ` +
          `${model} ${escalated.category}@${escalated.confidence}`,
      );
      return escalated;
    } catch (error: any) {
      if (error instanceof BudgetExceededError) {
        void this.budgetGuard.recordOverBudget();
        throw error;
      }
      if (error.message?.includes('Content blocked')) {
        throw error;
      }
      this.logger.warn(
        `Audio escalation with ${model} failed, keeping transcript verdict ` +
          `${screen.category}@${screen.confidence}: ${error.message}`,
      );
      return screen;
    }
  }

  private formatFor(audioPath: string): string {
    const ext = audioPath.toLowerCase().split('.').pop() ?? '';
    return FORMAT_BY_EXT[ext] ?? 'ogg';
  }

  private parse(completion: any): AnalysisResult | null {
    const content = completion?.choices?.[0]?.message?.content;
    if (!content) {
      return null;
    }
    let parsed: { category: string | null; confidence: number; reasoning: string };
    try {
      parsed = JSON.parse(content);
    } catch {
      return null;
    }
    let category: HarmCategory | null = null;
    if (parsed.category && Object.values(HarmCategory).includes(parsed.category as HarmCategory)) {
      category = parsed.category as HarmCategory;
    }
    return {
      category,
      confidence: Math.max(0, Math.min(100, parsed.confidence || 0)),
      reasoning: parsed.reasoning || 'No reasoning provided',
    };
  }

  private buildPrompt(language?: string): string {
    const isHebrew = language === 'he' || language === 'hebrew';
    if (isHebrew) {
      return `אתה מערכת ניתוח בטיחות עבור הודעות קוליות. נותחה הודעה קולית של ילד מנוטר. שפוט גם את המילים וגם את הטון הקולי (בכי, צרחות, פחד, תוקפנות, סרקזם) — הטון יכול לשנות את המשמעות לחלוטין.

קטגוריות: THREATS_VIOLENCE, HARASSMENT, HATE_SPEECH, SEXUAL_CONTENT, SELF_HARM, PROFANITY, RUDE_DISRESPECTFUL.

החזר אובייקט JSON:
- category: קטגוריית המדיניות (או null אם בטוח)
- confidence: מספר 0-100
- reasoning: הסבר קצר הכולל מה הטון הוסיף

חשוב: כל הטקסט בפלט בעברית.`;
    }
    return `You are a safety analysis system for voice messages from a monitored child. Judge BOTH the spoken words AND the vocal tone (crying, screaming, fear, aggression, sarcasm) — tone can change the meaning entirely (a "threat" said laughing may be banter; an "I'm fine" said sobbing may be SELF_HARM).

Categories: THREATS_VIOLENCE, HARASSMENT, HATE_SPEECH, SEXUAL_CONTENT, SELF_HARM, PROFANITY, RUDE_DISRESPECTFUL.

Return a JSON object:
- category: the policy category (or null if safe)
- confidence: a number 0-100
- reasoning: a brief explanation noting what the tone added

Apply policies consistently.`;
  }
}
