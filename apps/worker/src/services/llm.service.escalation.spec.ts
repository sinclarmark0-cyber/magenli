import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { LLMService } from './llm.service';
import { ApiErrorHandlerService } from './api-error-handler.service';
import { PromptGeneratorService } from './prompt-generator.service';
import { OpenRouterClientService } from './openrouter-client.service';
import { BudgetGuardService } from './budget-guard.service';
import { PiiRedactorService } from './pii-redactor.service';
import { EscalationPolicyService } from './escalation-policy.service';

const completion = (category: string | null, confidence: number) => ({
  choices: [
    {
      message: {
        content: JSON.stringify({ category, confidence, reasoning: 'r' }),
      },
    },
  ],
});

describe('LLMService — two-stage escalation', () => {
  let service: LLMService;
  let createMock: jest.Mock;

  const build = async (env: Record<string, string>): Promise<void> => {
    createMock = jest.fn();
    const fakeClient = { chat: { completions: { create: createMock } } };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LLMService,
        PiiRedactorService,
        EscalationPolicyService,
        {
          provide: ConfigService,
          useValue: { get: jest.fn((key: string) => env[key]) },
        },
        {
          provide: ApiErrorHandlerService,
          useValue: {
            handleApiError: jest.fn((err: any) => {
              throw err;
            }),
          },
        },
        { provide: PromptGeneratorService, useValue: {} },
        {
          provide: OpenRouterClientService,
          useValue: {
            getChatClient: jest.fn().mockResolvedValue(fakeClient),
            resolveModel: (m: string) => m,
          },
        },
        {
          provide: BudgetGuardService,
          useValue: { recordSuccess: jest.fn(), recordOverBudget: jest.fn() },
        },
      ],
    }).compile();

    service = module.get(LLMService);
  };

  const ESCALATION_ENV = { ANALYSIS_ESCALATION_MODEL: 'magenli-escalation' };

  afterEach(() => jest.clearAllMocks());

  it('re-judges an in-band screen positive with the escalation model and returns its verdict', async () => {
    await build(ESCALATION_ENV);
    createMock
      .mockResolvedValueOnce(completion('PROFANITY', 75)) // screen
      .mockResolvedValueOnce(completion(null, 88)); // escalation overturns

    const result = await service.analyzeText('some message', [], 'acc-1');

    expect(createMock).toHaveBeenCalledTimes(2);
    expect(createMock.mock.calls[0][0].model).toBe('magenli-text-primary');
    expect(createMock.mock.calls[1][0].model).toBe('magenli-escalation');
    expect(result.category).toBeNull();
  });

  it('keeps an escalation confirmation, including its confidence', async () => {
    await build(ESCALATION_ENV);
    createMock
      .mockResolvedValueOnce(completion('THREATS_VIOLENCE', 60))
      .mockResolvedValueOnce(completion('THREATS_VIOLENCE', 92));

    const result = await service.analyzeText('some message', [], 'acc-1');

    expect(result).toMatchObject({ category: 'THREATS_VIOLENCE', confidence: 92 });
  });

  it('does not escalate clear positives above the band', async () => {
    await build(ESCALATION_ENV);
    createMock.mockResolvedValueOnce(completion('SEXUAL_CONTENT', 97));

    const result = await service.analyzeText('some message', [], 'acc-1');

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(result.category).toBe('SEXUAL_CONTENT');
  });

  it('does not escalate benign screen verdicts', async () => {
    await build(ESCALATION_ENV);
    createMock.mockResolvedValueOnce(completion(null, 60));

    const result = await service.analyzeText('some message', [], 'acc-1');

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(result.category).toBeNull();
  });

  it('fails open to the screen verdict when escalation errors', async () => {
    await build(ESCALATION_ENV);
    createMock
      .mockResolvedValueOnce(completion('HARASSMENT', 80))
      .mockRejectedValueOnce(new Error('model_not_in_allowlist'));

    const result = await service.analyzeText('some message', [], 'acc-1');

    expect(result).toMatchObject({ category: 'HARASSMENT', confidence: 80 });
  });

  it('is a no-op when ANALYSIS_ESCALATION_MODEL is unset', async () => {
    await build({});
    createMock.mockResolvedValueOnce(completion('PROFANITY', 75));

    const result = await service.analyzeText('some message', [], 'acc-1');

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ category: 'PROFANITY', confidence: 75 });
  });

  it('skips escalation when the escalation model equals the screen model', async () => {
    await build({
      ANALYSIS_ESCALATION_MODEL: 'magenli-text-primary',
    });
    createMock.mockResolvedValueOnce(completion('PROFANITY', 75));

    const result = await service.analyzeText('some message', [], 'acc-1');

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(result.category).toBe('PROFANITY');
  });
});
