import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { VisionService } from './vision.service';
import { ApiErrorHandlerService } from './api-error-handler.service';
import { OpenRouterClientService } from './openrouter-client.service';
import { PiiRedactorService } from './pii-redactor.service';
import { BudgetGuardService } from './budget-guard.service';
import { EscalationPolicyService } from './escalation-policy.service';
import { HarmCategory } from '../shared/prisma-types';

jest.mock('fs/promises', () => ({
  readFile: jest.fn().mockResolvedValue(Buffer.from('fake-image-bytes')),
  stat: jest.fn().mockResolvedValue({ size: 1024 }),
}));

describe('VisionService - provider safety blocks', () => {
  let service: VisionService;
  let safeCompletion: jest.Mock;

  beforeEach(async () => {
    safeCompletion = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VisionService,
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue(undefined) } },
        ApiErrorHandlerService,
        {
          provide: OpenRouterClientService,
          useValue: {
            getChatClient: jest.fn().mockResolvedValue({}),
            resolveModel: jest.fn((_m: string) => 'magenli-vision'),
          },
        },
        { provide: PiiRedactorService, useValue: { safeCompletion } },
        { provide: BudgetGuardService, useValue: { recordSuccess: jest.fn() } },
        { provide: EscalationPolicyService, useValue: { shouldEscalate: jest.fn().mockReturnValue(false) } },
      ],
    }).compile();

    service = module.get<VisionService>(VisionService);
  });

  it('returns a harmful detection when Gemini blocks the image (finish_reason=content_filter, empty content)', async () => {
    safeCompletion.mockResolvedValue({
      choices: [{ finish_reason: 'content_filter', message: { content: '' } }],
    });

    const result = await service.analyzeImage('/tmp/frame.jpg', [], 'account-1');

    expect(result.category).toBe(HarmCategory.THREATS_VIOLENCE);
    expect(result.confidence).toBeGreaterThanOrEqual(80);
  });

  it('returns a harmful detection for a blocked video (empty choices) instead of throwing', async () => {
    safeCompletion.mockResolvedValue({ choices: [] });

    const result = await service.analyzeVideoFrames(
      ['/tmp/f1.jpg', '/tmp/f2.jpg'],
      [],
      'account-1',
    );

    expect(result.category).toBe(HarmCategory.THREATS_VIOLENCE);
  });

  it('still parses a normal JSON response', async () => {
    safeCompletion.mockResolvedValue({
      choices: [
        {
          finish_reason: 'stop',
          message: { content: '{"category":null,"confidence":97,"reasoning":"Safe image"}' },
        },
      ],
    });

    const result = await service.analyzeImage('/tmp/img.jpg', [], 'account-1');

    expect(result.category).toBeNull();
    expect(result.confidence).toBe(97);
    expect(result.reasoning).toBe('Safe image');
  });
});
