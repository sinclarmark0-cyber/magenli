import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { LLMService } from './llm.service';
import { ApiErrorHandlerService } from './api-error-handler.service';
import { PromptGeneratorService } from './prompt-generator.service';
import { OpenRouterClientService } from './openrouter-client.service';
import { BudgetGuardService } from './budget-guard.service';
import { PiiRedactorService } from './pii-redactor.service';
import { EscalationPolicyService } from './escalation-policy.service';

describe('LLMService — PII redaction integration', () => {
  let service: LLMService;
  let createMock: jest.Mock;
  let piiRedactor: PiiRedactorService;

  beforeEach(async () => {
    createMock = jest.fn();
    const fakeClient = { chat: { completions: { create: createMock } } };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LLMService,
        PiiRedactorService,
        EscalationPolicyService,
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue(undefined) },
        },
        {
          provide: ApiErrorHandlerService,
          useValue: {
            handleApiError: jest.fn((err: any) => { throw err; }),
          },
        },
        {
          provide: PromptGeneratorService,
          useValue: {},
        },
        {
          provide: OpenRouterClientService,
          useValue: {
            getChatClient: jest.fn().mockResolvedValue(fakeClient),
            resolveModel: (m: string) => m,
          },
        },
        {
          provide: BudgetGuardService,
          useValue: {
            recordSuccess: jest.fn(),
            recordOverBudget: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<LLMService>(LLMService);
    piiRedactor = module.get<PiiRedactorService>(PiiRedactorService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('strips PII before the OpenAI client sees the payload', async () => {
    createMock.mockResolvedValue({
      choices: [{ message: { content: '{"category": null, "confidence": 50, "reasoning": "ok"}' } }],
    });

    const message = 'meet me at alice@example.com or call +15551234567';
    const context = [
      { senderName: 'John Smith', content: 'hey there' },
      { senderName: 'Mary Jones', content: 'hi' },
    ];

    await service.analyzeText(message, context, 'acct-1');

    expect(createMock).toHaveBeenCalledTimes(1);
    const sentPayload = createMock.mock.calls[0][0];
    // The prompt is split into multiple user turns (context first, current
    // message last) for prefix caching — assert across all of them.
    const userContent = sentPayload.messages
      .filter((m: any) => m.role === 'user')
      .map((m: any) => m.content)
      .join('\n');

    expect(userContent).not.toContain('alice@example.com');
    expect(userContent).not.toContain('+15551234567');
    expect(userContent).not.toContain('John Smith');
    expect(userContent).not.toContain('Mary Jones');
    expect(userContent).toMatch(/\[EMAIL\d+\]/);
    expect(userContent).toMatch(/\[PHONE\d+\]/);
    expect(userContent).toMatch(/\[USER_A\d+\]/);
  });

  it('detokenises tokens that appear in the LLM response before returning', async () => {
    // LLM response references the speaker by token in its reasoning text.
    createMock.mockResolvedValue({
      choices: [{
        message: {
          content: JSON.stringify({
            category: 'PROFANITY',
            confidence: 80,
            reasoning: '[USER_A1] used vulgar language',
          }),
        },
      }],
    });

    const result = await service.analyzeText('shit', [{ senderName: 'John Smith', content: 'prior' }], 'acct-1');

    expect(result.reasoning).toContain('John Smith');
    expect(result.reasoning).not.toContain('[USER_A1]');
  });

  it('falls through to the original payload when redact() throws — main job must not be interrupted', async () => {
    createMock.mockResolvedValue({
      choices: [{ message: { content: '{"category": null, "confidence": 0, "reasoning": "ok"}' } }],
    });

    // Force the redactor to throw on the next call. The expectation is that
    // analyzeText() still produces a result without rethrowing.
    jest.spyOn(piiRedactor, 'redact').mockImplementationOnce(() => {
      throw new Error('synthetic redactor failure');
    });

    const result = await service.analyzeText('any message', [], 'acct-1');
    expect(result).toEqual(expect.objectContaining({ category: null, reasoning: 'ok' }));

    // The OpenAI client was still called — the unredacted payload was sent.
    expect(createMock).toHaveBeenCalledTimes(1);
    const sentPayload = createMock.mock.calls[0][0];
    expect(sentPayload.messages[1].content).toContain('any message');
  });
});

describe('LLMService — insights robustness', () => {
  let service: LLMService;
  let createMock: jest.Mock;

  beforeEach(async () => {
    createMock = jest.fn();
    const fakeClient = { chat: { completions: { create: createMock } } };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LLMService,
        PiiRedactorService,
        EscalationPolicyService,
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue(undefined) } },
        {
          provide: ApiErrorHandlerService,
          useValue: {
            handleApiError: jest.fn((err: any) => { throw err; }),
          },
        },
        {
          provide: PromptGeneratorService,
          useValue: {
            generateTopicsPrompt: jest.fn().mockReturnValue('topics prompt'),
            generateSentimentPrompt: jest.fn().mockReturnValue('sentiment prompt'),
          },
        },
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

    service = module.get<LLMService>(LLMService);
  });

  const chat = [
    { senderName: 'A', content: 'hi', timestamp: new Date() },
    { senderName: 'B', content: 'hello', timestamp: new Date() },
    { senderName: 'A', content: 'how are you', timestamp: new Date() },
    { senderName: 'B', content: 'fine', timestamp: new Date() },
  ];

  it('retries topic summarization with more tokens when the model hit the output cap', async () => {
    createMock
      .mockResolvedValueOnce({
        choices: [{ message: { content: '{"topics": [{"name": "cut off mid-str' }, finish_reason: 'length' }],
      })
      .mockResolvedValueOnce({
        choices: [{
          message: { content: JSON.stringify({ topics: [{ name: 'greetings', count: 4 }], summary: 'small talk', topicCount: 1 }) },
          finish_reason: 'stop',
        }],
      });

    const result = await service.summarizeTopics(chat, 'Hebrew', 'acct-1');

    expect(createMock).toHaveBeenCalledTimes(2);
    expect(createMock.mock.calls[0][0].max_tokens).toBe(1000);
    expect(createMock.mock.calls[1][0].max_tokens).toBe(2000);
    expect(result.topics).toEqual([{ name: 'greetings', count: 4 }]);
  });

  it('does not retry when the first topic response is complete', async () => {
    createMock.mockResolvedValue({
      choices: [{
        message: { content: JSON.stringify({ topics: [], summary: 'quiet', topicCount: 0 }) },
        finish_reason: 'stop',
      }],
    });

    await service.summarizeTopics(chat, 'English', 'acct-1');

    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('rescues a bad aggregate count when per-message labels are present', async () => {
    createMock.mockResolvedValue({
      choices: [{
        message: {
          content: JSON.stringify({
            score: 10,
            positiveCount: 1,
            neutralCount: 1,
            negativeCount: 0, // sums to 2 for 4 messages — would previously throw
            trend: 'stable',
            sentiments: ['neutral', 'neutral', 'neutral', 'positive'],
          }),
        },
        finish_reason: 'stop',
      }],
    });

    const result = await service.analyzeSentiment(chat, 'English', 'acct-1');

    expect(result.positiveCount).toBe(1);
    expect(result.neutralCount).toBe(3);
    expect(result.messageSentiments).toHaveLength(4);
  });

  it('zeroes sentiment counts when the model provides no usable labels', async () => {
    createMock.mockResolvedValue({
      choices: [{
        message: {
          content: JSON.stringify({
            score: 0,
            positiveCount: 1,
            neutralCount: 2,
            negativeCount: 0, // 3 of 4 — model-reported counts are NOT trusted without labels
            trend: 'stable',
          }),
        },
        finish_reason: 'stop',
      }],
    });

    const result = await service.analyzeSentiment(chat, 'English', 'acct-1');

    expect(result.positiveCount).toBe(0);
    expect(result.neutralCount).toBe(0);
    expect(result.negativeCount).toBe(0);
    expect(result.messageSentiments).toBeNull();
  });

  it('zeroes counts instead of throwing when counts are wildly off and no labels are present', async () => {
    const bigChat = Array.from({ length: 20 }, (_, i) => ({
      senderName: 'A', content: `msg ${i}`, timestamp: new Date(),
    }));
    createMock.mockResolvedValue({
      choices: [{
        message: {
          content: JSON.stringify({
            score: 0, positiveCount: 2, neutralCount: 0, negativeCount: 0, trend: 'stable',
          }),
        },
        finish_reason: 'stop',
      }],
    });

    const result = await service.analyzeSentiment(bigChat, 'English', 'acct-1');

    expect(result.positiveCount).toBe(0);
    expect(result.neutralCount).toBe(0);
    expect(result.negativeCount).toBe(0);
    expect(result.messageSentiments).toBeNull();
  });

  it('chunks long conversations and aggregates labels across windows', async () => {
    // 160 messages → chunks of 75 + 75 + 10
    const longChat = Array.from({ length: 160 }, (_, i) => ({
      senderName: 'A', content: `msg ${i}`, timestamp: new Date(),
    }));
    createMock.mockImplementation((payload: any) => {
      const lineCount = payload.messages[1].content.split('\n').length - 1;
      // First chunk positive, the rest negative → declining trend
      const firstMsgMatch = payload.messages[1].content.match(/msg (\d+)/);
      const firstIndex = firstMsgMatch ? Number(firstMsgMatch[1]) : 0;
      const labels = Array.from({ length: lineCount }, (_, j) =>
        firstIndex + j < 75 ? 'positive' : 'negative',
      );
      return Promise.resolve({
        choices: [{
          message: {
            content: JSON.stringify({
              score: 0,
              positiveCount: labels.filter((l) => l === 'positive').length,
              neutralCount: 0,
              negativeCount: labels.filter((l) => l === 'negative').length,
              trend: 'stable',
              sentiments: labels,
            }),
          },
          finish_reason: 'stop',
        }],
      });
    });

    const result = await service.analyzeSentiment(longChat, 'English', 'acct-1');

    expect(createMock).toHaveBeenCalledTimes(3);
    expect(result.messageSentiments).toHaveLength(160);
    expect(result.positiveCount).toBe(75);
    expect(result.neutralCount).toBe(0);
    expect(result.negativeCount).toBe(85);
    expect(result.score).toBe(Math.round(((75 + 0) - 85) / 160 * 100));
    expect(result.trend).toBe('declining');
  });

  it('accepts small label-count drift and aligns best-effort', async () => {
    createMock.mockResolvedValue({
      choices: [{
        message: {
          content: JSON.stringify({
            score: 0, positiveCount: 2, neutralCount: 1, negativeCount: 0, trend: 'stable',
            // model dropped 2 entries from a 5-message window
            sentiments: ['positive', 'neutral', 'positive'],
          }),
        },
        finish_reason: 'stop',
      }],
    });
    const five = Array.from({ length: 5 }, (_, i) => ({
      senderName: 'A', content: `msg ${i}`, timestamp: new Date(),
    }));

    const result = await service.analyzeSentiment(five, 'English', 'acct-1');

    expect(result.messageSentiments).toHaveLength(5);
    expect(result.positiveCount).toBe(2);
    expect(result.neutralCount).toBe(3); // 1 real + 2 padded
  });

  it('discards labels when the count drift is too large', async () => {
    createMock.mockResolvedValue({
      choices: [{
        message: {
          content: JSON.stringify({
            score: 0, positiveCount: 2, neutralCount: 0, negativeCount: 0, trend: 'stable',
            sentiments: ['positive', 'positive'], // 2 of 20 — way off
          }),
        },
        finish_reason: 'stop',
      }],
    });
    const twenty = Array.from({ length: 20 }, (_, i) => ({
      senderName: 'A', content: `msg ${i}`, timestamp: new Date(),
    }));

    const result = await service.analyzeSentiment(twenty, 'English', 'acct-1');

    expect(result.messageSentiments).toBeNull();
    expect(result.positiveCount).toBe(0);
  });

  it('retries a chunk once when the response is cut before valid JSON', async () => {
    createMock
      .mockResolvedValueOnce({
        choices: [{ message: { content: '{"score": "' }, finish_reason: 'length' }],
      })
      .mockResolvedValueOnce({
        choices: [{
          message: {
            content: JSON.stringify({
              score: 5, positiveCount: 2, neutralCount: 1, negativeCount: 1, trend: 'stable',
              sentiments: ['positive', 'neutral', 'negative', 'positive'],
            }),
          },
          finish_reason: 'stop',
        }],
      });

    const result = await service.analyzeSentiment(chat, 'English', 'acct-1');

    expect(createMock).toHaveBeenCalledTimes(2);
    expect(result.messageSentiments).toHaveLength(4);
    expect(result.positiveCount).toBe(2);
  });

  it('fails the analysis when a chunk of a long conversation yields no labels', async () => {
    const longChat = Array.from({ length: 160 }, (_, i) => ({
      senderName: 'A', content: `msg ${i}`, timestamp: new Date(),
    }));
    let call = 0;
    createMock.mockImplementation(() => {
      call++;
      if (call === 2) {
        // Chunk without a sentiments array
        return Promise.resolve({
          choices: [{
            message: { content: JSON.stringify({ score: 0, positiveCount: 0, neutralCount: 0, negativeCount: 0, trend: 'stable' }) },
            finish_reason: 'stop',
          }],
        });
      }
      return Promise.resolve({
        choices: [{
          message: {
            content: JSON.stringify({
              score: 0, positiveCount: 0, neutralCount: 75, negativeCount: 0, trend: 'stable',
              sentiments: Array(75).fill('neutral'),
            }),
          },
          finish_reason: 'stop',
        }],
      });
    });

    await expect(service.analyzeSentiment(longChat, 'English', 'acct-1')).rejects.toThrow(
      /chunk starting at message 75/,
    );
  });
});
