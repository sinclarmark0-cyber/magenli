import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ApiErrorHandlerService } from './api-error-handler.service';
import { HarmCategory } from '../shared/prisma-types';

describe('ApiErrorHandlerService', () => {
  let service: ApiErrorHandlerService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ApiErrorHandlerService,
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue(undefined) },
        },
      ],
    }).compile();

    service = module.get<ApiErrorHandlerService>(ApiErrorHandlerService);
  });

  describe('detectSafetyBlockFromCompletion', () => {
    it('returns null for a normal completion with content', () => {
      const completion = {
        choices: [
          {
            finish_reason: 'stop',
            message: { content: '{"category":null,"confidence":95,"reasoning":"safe"}' },
          },
        ],
      };

      expect(service.detectSafetyBlockFromCompletion(completion, 'magenli-vision')).toBeNull();
    });

    it('detects a Gemini block surfaced as finish_reason content_filter', () => {
      const completion = {
        choices: [{ finish_reason: 'content_filter', message: { content: '' } }],
      };

      const result = service.detectSafetyBlockFromCompletion(completion, 'magenli-vision');

      expect(result).not.toBeNull();
      expect(result!.category).toBe(HarmCategory.THREATS_VIOLENCE);
      expect(result!.confidence).toBeGreaterThanOrEqual(80);
      expect(result!.reasoning).toContain('content_filter');
    });

    it('detects Gemini-native finish reasons PROHIBITED_CONTENT and SAFETY case-insensitively', () => {
      for (const finishReason of ['PROHIBITED_CONTENT', 'SAFETY', 'prohibited_content']) {
        const completion = {
          choices: [{ finish_reason: finishReason, message: { content: '' } }],
        };

        const result = service.detectSafetyBlockFromCompletion(completion, 'magenli-vision');

        expect(result).not.toBeNull();
        expect(result!.category).toBe(HarmCategory.THREATS_VIOLENCE);
      }
    });

    it('detects an empty choices array (Gemini returns no candidates when blocked)', () => {
      const completion = { choices: [] };

      const result = service.detectSafetyBlockFromCompletion(completion, 'magenli-vision');

      expect(result).not.toBeNull();
      expect(result!.category).toBe(HarmCategory.THREATS_VIOLENCE);
    });

    it('does not flag a length-truncated response as a safety block', () => {
      const completion = {
        choices: [{ finish_reason: 'length', message: { content: '{"category":' } }],
      };

      expect(service.detectSafetyBlockFromCompletion(completion, 'magenli-vision')).toBeNull();
    });

    it('detects an OpenRouter 200-with-error safety block payload', () => {
      const completion = {
        error: {
          code: 403,
          message: 'Provider returned error: PROHIBITED_CONTENT',
        },
        choices: [],
      };

      const result = service.detectSafetyBlockFromCompletion(completion, 'magenli-vision');

      expect(result).not.toBeNull();
      expect(result!.category).toBe(HarmCategory.THREATS_VIOLENCE);
    });
  });

  describe('handleApiError with Gemini-style thrown errors', () => {
    it('treats a thrown error mentioning PROHIBITED_CONTENT as a harmful detection', () => {
      const apiError = {
        status: 400,
        message: 'Gemini generateContent failed: finishReason=PROHIBITED_CONTENT',
      };

      const result = service.handleApiError(apiError, 'magenli-vision');

      expect(result.category).toBe(HarmCategory.THREATS_VIOLENCE);
    });

    it('treats a thrown error mentioning content_filter (underscored) as a harmful detection', () => {
      const apiError = {
        status: 400,
        message: 'OpenRouter error: finish_reason=content_filter, no candidates returned',
      };

      const result = service.handleApiError(apiError, 'magenli-vision');

      expect(result.category).toBe(HarmCategory.THREATS_VIOLENCE);
    });

    it('still throws for unrelated API errors', () => {
      const apiError = { status: 500, message: 'Internal server error' };

      expect(() => service.handleApiError(apiError, 'magenli-vision')).toThrow();
    });
  });
});
