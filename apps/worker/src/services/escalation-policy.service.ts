import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Two-stage escalation policy (docs/ANALYSIS_ACCURACY_IMPROVEMENT_PLAN.md, P1).
 *
 * The cheap screen model classifies every message/image; when it flags a
 * category with confidence inside the escalation band, a stronger model
 * re-judges the same input before a Detection is created or a Tier-1
 * behavioral trigger fires. Below the band the verdict would be filtered out
 * anyway as borderline noise; above it the screen is trusted as a clear
 * positive. Benign screen verdicts never escalate — that would mean
 * escalating everything.
 *
 * Disabled unless ANALYSIS_ESCALATION_MODEL is set, so existing deployments
 * are unaffected until a stronger model is configured.
 */
const DEFAULT_MIN_CONF = 50;
const DEFAULT_MAX_CONF = 90;

@Injectable()
export class EscalationPolicyService {
  private readonly logger = new Logger(EscalationPolicyService.name);

  constructor(private configService: ConfigService) {}

  /** Escalation model alias, or null when the tier is disabled. */
  getModel(): string | null {
    const model = this.configService
      .get<string>('ANALYSIS_ESCALATION_MODEL')
      ?.trim();
    return model ? model : null;
  }

  isEnabled(): boolean {
    return this.getModel() !== null;
  }

  /**
   * Audio-native escalation model (accuracy plan P2): re-judges borderline
   * voice transcripts against the raw audio so vocal tone (crying, screaming,
   * aggression, sarcasm) is recovered. Separate knob from the text/vision
   * escalation model and OFF by default — provider audio support must be
   * validated before enabling on the fleet.
   */
  getAudioModel(): string | null {
    const model = this.configService
      .get<string>('ANALYSIS_AUDIO_ESCALATION_MODEL')
      ?.trim();
    return model ? model : null;
  }

  isAudioEnabled(): boolean {
    return this.getAudioModel() !== null;
  }

  /** Whether a borderline transcript verdict warrants raw-audio re-judgement. */
  shouldEscalateAudio(category: string | null, confidence: number): boolean {
    if (!this.isAudioEnabled() || category === null) {
      return false;
    }
    return confidence >= this.minConfidence() && confidence <= this.maxConfidence();
  }

  /**
   * Whether a screen-stage verdict warrants a second opinion: a non-benign
   * category with confidence inside [min, max] (inclusive).
   */
  shouldEscalate(category: string | null, confidence: number): boolean {
    if (!this.isEnabled() || category === null) {
      return false;
    }
    return confidence >= this.minConfidence() && confidence <= this.maxConfidence();
  }

  private minConfidence(): number {
    return this.intConfig('ANALYSIS_ESCALATION_MIN_CONF', DEFAULT_MIN_CONF);
  }

  private maxConfidence(): number {
    return this.intConfig('ANALYSIS_ESCALATION_MAX_CONF', DEFAULT_MAX_CONF);
  }

  private intConfig(key: string, fallback: number): number {
    const raw = this.configService.get<string>(key);
    const parsed = Number(raw);
    if (raw === undefined || raw === '' || !Number.isFinite(parsed)) {
      return fallback;
    }
    return parsed;
  }
}
