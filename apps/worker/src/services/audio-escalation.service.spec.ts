import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AudioEscalationService } from './audio-escalation.service';
import { OpenRouterClientService } from './openrouter-client.service';
import { EscalationPolicyService } from './escalation-policy.service';
import { BudgetGuardService } from './budget-guard.service';
import { AnalysisResult } from './api-error-handler.service';
import { HarmCategory } from '../shared/prisma-types';

const verdictCompletion = (category: string | null, confidence: number) => ({
  choices: [{ message: { content: JSON.stringify({ category, confidence, reasoning: 'tone' }) } }],
});

describe('AudioEscalationService', () => {
  let createMock: jest.Mock;
  let tmp: string;
  let audioPath: string;

  const build = async (env: Record<string, string | number>): Promise<AudioEscalationService> => {
    createMock = jest.fn();
    const fakeClient = { chat: { completions: { create: createMock } } };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AudioEscalationService,
        EscalationPolicyService,
        { provide: ConfigService, useValue: { get: jest.fn((k: string) => env[k]) } },
        {
          provide: OpenRouterClientService,
          useValue: {
            resolveModel: (m: string) => m,
            getChatClient: jest.fn().mockResolvedValue(fakeClient),
          },
        },
        { provide: BudgetGuardService, useValue: { recordSuccess: jest.fn(), recordOverBudget: jest.fn() } },
      ],
    }).compile();
    return module.get(AudioEscalationService);
  };

  const screen: AnalysisResult = { category: HarmCategory.THREATS_VIOLENCE, confidence: 70, reasoning: 'transcript' };

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'audio-esc-'));
    audioPath = join(tmp, 'voice.ogg');
    writeFileSync(audioPath, 'fake-opus-bytes');
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  it('is a no-op (no API call) when no audio escalation model is configured', async () => {
    const svc = await build({});
    const out = await svc.maybeEscalate(screen, audioPath, 'acc-1', 'en');
    expect(out).toBe(screen);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('re-judges a borderline transcript against the raw audio and returns the new verdict', async () => {
    const svc = await build({ ANALYSIS_AUDIO_ESCALATION_MODEL: 'magenli-audio-escalation' });
    createMock.mockResolvedValue(verdictCompletion(null, 30)); // tone overturns to benign

    const out = await svc.maybeEscalate(screen, audioPath, 'acc-1', 'en');

    expect(createMock).toHaveBeenCalledTimes(1);
    const payload = createMock.mock.calls[0][0];
    expect(payload.model).toBe('magenli-audio-escalation');
    const audioPart = payload.messages[1].content.find((p: any) => p.type === 'input_audio');
    expect(audioPart.input_audio.format).toBe('ogg');
    expect(typeof audioPart.input_audio.data).toBe('string');
    expect(audioPart.input_audio.data).not.toContain('data:'); // raw base64, not a data URI
    expect(out.category).toBeNull();
  });

  it('does not escalate a benign transcript verdict', async () => {
    const svc = await build({ ANALYSIS_AUDIO_ESCALATION_MODEL: 'magenli-audio-escalation' });
    const benign: AnalysisResult = { category: null, confidence: 0, reasoning: 'safe' };
    const out = await svc.maybeEscalate(benign, audioPath, 'acc-1', 'en');
    expect(out).toBe(benign);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('does not escalate a high-confidence transcript hit (above the band)', async () => {
    const svc = await build({ ANALYSIS_AUDIO_ESCALATION_MODEL: 'magenli-audio-escalation' });
    const out = await svc.maybeEscalate({ ...screen, confidence: 96 }, audioPath, 'acc-1', 'en');
    expect(out.confidence).toBe(96);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('skips escalation when the file exceeds the size cap', async () => {
    const svc = await build({
      ANALYSIS_AUDIO_ESCALATION_MODEL: 'magenli-audio-escalation',
      ANALYSIS_AUDIO_ESCALATION_MAX_MB: 0, // any non-empty file exceeds
    });
    const out = await svc.maybeEscalate(screen, audioPath, 'acc-1', 'en');
    expect(out).toBe(screen);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('fails open to the transcript verdict when the audio model errors', async () => {
    const svc = await build({ ANALYSIS_AUDIO_ESCALATION_MODEL: 'magenli-audio-escalation' });
    createMock.mockRejectedValue(new Error('provider has no audio support'));
    const out = await svc.maybeEscalate(screen, audioPath, 'acc-1', 'en');
    expect(out).toBe(screen);
  });
});
