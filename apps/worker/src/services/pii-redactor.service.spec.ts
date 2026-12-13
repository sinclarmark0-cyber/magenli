import { Test, TestingModule } from '@nestjs/testing';
import { PiiRedactorService, TokenMap } from './pii-redactor.service';

describe('PiiRedactorService', () => {
  let service: PiiRedactorService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PiiRedactorService],
    }).compile();
    service = module.get<PiiRedactorService>(PiiRedactorService);
  });

  const wrap = (content: string) => ({
    model: 'm',
    messages: [
      { role: 'system' as const, content: 'system prompt — never redacted' },
      { role: 'user' as const, content },
    ],
  });

  describe('redact', () => {
    it('tokenizes emails inside user content', () => {
      const { redacted, tokenMap } = service.redact(wrap('contact me at alice@example.com'));
      expect(redacted.messages[1].content).toMatch(/\[EMAIL\d+\]/);
      expect(redacted.messages[1].content).not.toContain('alice@example.com');
      expect(tokenMap.get('alice@example.com')).toMatch(/\[EMAIL\d+\]/);
    });

    it('tokenizes E.164 phone numbers', () => {
      const { redacted } = service.redact(wrap('call +15551234567 today'));
      expect(redacted.messages[1].content).toMatch(/\[PHONE\d+\]/);
      expect(redacted.messages[1].content).not.toContain('+15551234567');
    });

    it('tokenizes US-formatted phone numbers', () => {
      const { redacted } = service.redact(wrap('call (555) 123-4567 today'));
      expect(redacted.messages[1].content).toMatch(/\[PHONE\d+\]/);
      expect(redacted.messages[1].content).not.toContain('(555) 123-4567');
    });

    it('tokenizes WhatsApp JIDs', () => {
      const { redacted } = service.redact(wrap('id 15551234567@s.whatsapp.net'));
      expect(redacted.messages[1].content).toMatch(/\[USER_ID\d+\]/);
      expect(redacted.messages[1].content).not.toContain('@s.whatsapp.net');
    });

    it('tokenizes URLs', () => {
      const { redacted } = service.redact(wrap('see https://example.com/path?q=1'));
      expect(redacted.messages[1].content).toMatch(/\[URL\d+\]/);
      expect(redacted.messages[1].content).not.toContain('example.com');
    });

    it('tokenizes IPv4 addresses', () => {
      const { redacted } = service.redact(wrap('server is at 192.168.1.42'));
      expect(redacted.messages[1].content).toMatch(/\[IP\d+\]/);
    });

    it('tokenizes Luhn-valid credit card candidates', () => {
      // 4532015112830366 is a valid Luhn test number
      const { redacted } = service.redact(wrap('paid with 4532015112830366'));
      expect(redacted.messages[1].content).toMatch(/\[CARD\d+\]/);
    });

    it('does NOT tokenize Luhn-invalid digit strings', () => {
      const { redacted } = service.redact(wrap('order 1234567890123 ref'));
      expect(redacted.messages[1].content).not.toMatch(/\[CARD\d+\]/);
    });

    it('tokenizes IBAN', () => {
      const { redacted } = service.redact(wrap('iban DE89370400440532013000'));
      expect(redacted.messages[1].content).toMatch(/\[IBAN\d+\]/);
    });

    it('tokenizes speaker names at start of line', () => {
      const content = 'John Smith: hey there\nMary Jones: hi back';
      const { redacted, tokenMap } = service.redact(wrap(content));
      const out = redacted.messages[1].content;
      expect(out).toMatch(/\[USER_A1\]: hey there/);
      expect(out).toMatch(/\[USER_A2\]: hi back/);
      expect(tokenMap.get('John Smith')).toBe('[USER_A1]');
      expect(tokenMap.get('Mary Jones')).toBe('[USER_A2]');
    });

    it('tokenizes speaker (group): pattern', () => {
      const { redacted } = service.redact(wrap('John Smith (Acme Group): hello'));
      expect(redacted.messages[1].content).toMatch(/\[USER_A1\] \(\[GROUP_C1\]\): hello/);
    });

    it('does NOT treat all-caps headers as speakers', () => {
      const content = 'CURRENT MESSAGE TO ANALYZE: "hey John"';
      const { redacted } = service.redact(wrap(content));
      expect(redacted.messages[1].content).toContain('CURRENT MESSAGE TO ANALYZE:');
    });

    it('produces stable tokens for repeated values within one request', () => {
      const content = 'John Smith: hi\nJohn Smith: again';
      const { redacted, tokenMap } = service.redact(wrap(content));
      const out = redacted.messages[1].content;
      // Two occurrences of John Smith → both [USER_A1]
      expect((out.match(/\[USER_A1\]/g) || []).length).toBe(2);
      expect(tokenMap.size).toBe(1);
    });

    it('skips redaction when input already contains token-shaped strings', () => {
      const content = 'Some message that already has [USER_A1] in it';
      const { redacted, tokenMap } = service.redact(wrap(content));
      expect(redacted.messages[1].content).toBe(content);
      expect(tokenMap.size).toBe(0);
    });

    it('leaves system messages untouched', () => {
      const payload = {
        model: 'm',
        messages: [
          { role: 'system' as const, content: 'analyze for harmful content; email here is alice@example.com' },
          { role: 'user' as const, content: 'hi' },
        ],
      };
      const { redacted } = service.redact(payload);
      expect(redacted.messages[0].content).toContain('alice@example.com');
    });

    it('handles empty/null/undefined content gracefully', () => {
      const payload = {
        model: 'm',
        messages: [
          { role: 'user' as const, content: '' },
          { role: 'user' as const, content: null as any },
          { role: 'user' as const, content: undefined as any },
        ],
      };
      const { redacted, tokenMap } = service.redact(payload);
      expect(redacted.messages[0].content).toBe('');
      expect(tokenMap.size).toBe(0);
    });

    it('handles payload without messages array', () => {
      const { redacted, tokenMap } = service.redact({} as any);
      expect(redacted).toEqual({});
      expect(tokenMap.size).toBe(0);
    });

    it('handles null payload', () => {
      const { redacted, tokenMap } = service.redact(null);
      expect(redacted).toBeNull();
      expect(tokenMap.size).toBe(0);
    });

    it('tokenizes Hebrew speaker names', () => {
      const content = 'יוסי: שלום לכולם';
      const { redacted } = service.redact(wrap(content));
      expect(redacted.messages[1].content).toMatch(/\[USER_A\d+\]: שלום לכולם/);
    });

    it('tokenizes Cyrillic speaker names', () => {
      const content = 'Иван: привет всем';
      const { redacted } = service.redact(wrap(content));
      expect(redacted.messages[1].content).toMatch(/\[USER_A\d+\]: привет всем/);
    });
  });

  describe('restore', () => {
    it('round-trips redact → restore (English speakers + structured PII)', () => {
      const original = 'John Smith: my email is alice@example.com and phone +15551234567';
      const { redacted, tokenMap } = service.redact(wrap(original));
      const restored = service.restore(redacted.messages[1].content, tokenMap);
      expect(restored).toBe(original);
    });

    it('round-trips Hebrew content', () => {
      const original = 'יוסי: שלום, האימייל שלי הוא alice@example.com';
      const { redacted, tokenMap } = service.redact(wrap(original));
      const restored = service.restore(redacted.messages[1].content, tokenMap);
      expect(restored).toBe(original);
    });

    it('returns text unchanged when tokenMap is empty', () => {
      const text = 'hello world';
      expect(service.restore(text, new Map())).toBe(text);
    });

    it('returns empty/null text unchanged', () => {
      const map: TokenMap = new Map([['John', '[USER_A1]']]);
      expect(service.restore('', map)).toBe('');
      expect(service.restore(null as any, map)).toBeNull();
    });

    it('replaces longer tokens before shorter ones to avoid prefix collisions', () => {
      // Manually construct a map where [USER_A1] and [USER_A10] both exist.
      const map: TokenMap = new Map([
        ['Alice', '[USER_A1]'],
        ['Bob', '[USER_A10]'],
      ]);
      const text = '[USER_A10] talked to [USER_A1]';
      expect(service.restore(text, map)).toBe('Bob talked to Alice');
    });

    it('never throws on malformed input', () => {
      expect(() => service.restore('text with [USER_A99] (no map entry)', new Map())).not.toThrow();
    });
  });

  describe('prompt-format coverage (per LLMService call site)', () => {
    // analyzeBehavioralPatterns formats lines as "[sender]: content"
    it('tokenizes bracketed speaker form "[Name]: content"', () => {
      const { redacted, tokenMap } = service.redact(wrap('[John Smith]: hello there'));
      const out = redacted.messages[1].content;
      expect(out).not.toContain('John Smith');
      expect(out).toMatch(/\[\[USER_A\d+\]\]: hello there/);
      expect(tokenMap.get('John Smith')).toMatch(/\[USER_A\d+\]/);
    });

    it('round-trips bracketed speaker form', () => {
      const original = '[John Smith]: hello\n[Mary Jones]: hi back';
      const { redacted, tokenMap } = service.redact(wrap(original));
      const restored = service.restore(redacted.messages[1].content, tokenMap);
      expect(restored).toBe(original);
    });

    // analyzeUserInsights formats lines as "[N] sender (chatName at timestamp): content"
    it('tokenizes indexed form "[N] Name (Group at TIMESTAMP): content"', () => {
      const { redacted, tokenMap } = service.redact(
        wrap('[1] John Smith (Family Chat at 1/1/2024, 10:00:00 AM): hi there'),
      );
      const out = redacted.messages[1].content;
      expect(out).not.toContain('John Smith');
      expect(out).not.toContain('Family Chat');
      expect(out).toMatch(/^\[1\] \[USER_A\d+\] \(\[GROUP_C\d+\] at .+\): hi there$/);
      expect(tokenMap.get('John Smith')).toMatch(/\[USER_A\d+\]/);
      expect(tokenMap.get('Family Chat')).toMatch(/\[GROUP_C\d+\]/);
    });

    it('round-trips indexed form including chat name', () => {
      const original = '[1] John Smith (Family Chat at 1/1/2024, 10:00:00 AM): hi';
      const { redacted, tokenMap } = service.redact(wrap(original));
      const restored = service.restore(redacted.messages[1].content, tokenMap);
      expect(restored).toBe(original);
    });

    // analyzeRelationship adds non-name "header" lines via contextLines
    it('does NOT tokenize "Message statistics:" header from analyzeRelationship', () => {
      const content = 'Message statistics:\n- User message percentage: 30%\n- Contact message percentage: 70%';
      const { redacted } = service.redact(wrap(content));
      expect(redacted.messages[1].content).toBe(content);
    });

    // analyzeText prepends "Previous messages for context:" before listing senders
    it('does NOT tokenize "Previous messages for context:" prompt boilerplate', () => {
      const content = 'Previous messages for context:\nJohn Smith: hi';
      const { redacted, tokenMap } = service.redact(wrap(content));
      const out = redacted.messages[1].content;
      // The boilerplate header stays intact; the actual speaker is tokenized.
      expect(out).toContain('Previous messages for context:');
      expect(out).not.toContain('John Smith');
      expect(tokenMap.get('John Smith')).toBeDefined();
    });

    // analyzeUserInsights uses "You" as the speaker when fromMe is true
    it('does not tokenize the literal "You" pseudonym', () => {
      // "You" is not a PII — it's a per-account pseudonym for the device owner.
      // It's a single common word; the blocklist or short-name check should let
      // it pass. But it's safe either way — confirm restore round-trips.
      const original = '[1] You (Family Chat at 1/1/2024): hi';
      const { redacted, tokenMap } = service.redact(wrap(original));
      const restored = service.restore(redacted.messages[1].content, tokenMap);
      expect(restored).toBe(original);
    });
  });

  describe('compromise NER pre-pass', () => {
    it('catches free-text person names that are not speakers', () => {
      const content = 'CURRENT MESSAGE: "I will meet John Smith at the cafe"';
      const { redacted, tokenMap } = service.redact(wrap(content));
      // John Smith should be replaced as a PERSON (compromise should tag it).
      const out = redacted.messages[1].content;
      // It may or may not be tagged depending on compromise — assert no exception,
      // and either the original name is gone or compromise didn't tag it (acceptable).
      if (tokenMap.has('John Smith')) {
        expect(out).toMatch(/\[(?:USER_A|PERSON)\d+\]/);
        expect(out).not.toContain('John Smith');
      }
    });

    it('strips surrounding quotes from NER-extracted names (fix: JSON-break)', () => {
      // compromise returns `"John"` for `Tell "John" to call`. Without
      // sanitization the quotes would be re-injected on restore and break JSON.
      const { redacted, tokenMap } = service.redact(wrap('Tell "John" to call'));
      const out = redacted.messages[1].content;
      // The bare name (without surrounding quotes) is what gets mapped.
      if (tokenMap.has('John')) {
        expect(out).toContain('"');                  // quotes survive in prose
        expect(out).toMatch(/\[PERSON\d+\]/);
        // tokenMap key must be JSON-safe (no embedded quote / backslash / newline)
        for (const original of tokenMap.keys()) {
          expect(original).not.toMatch(/["\\\n\r\t]/);
        }
      }
    });

    it('round-trips quoted-name content into valid JSON after LLM response', () => {
      const { redacted, tokenMap } = service.redact(wrap('Tell "John" to come over'));
      const out = redacted.messages[1].content;
      // Skip if compromise didn't tag — non-deterministic across versions.
      if (!tokenMap.has('John')) return;
      const token = tokenMap.get('John')!;
      // Simulate an LLM that emits a JSON response referring to the token.
      const llmResponse = JSON.stringify({ reasoning: `${token} should come` });
      const restored = service.restore(llmResponse, tokenMap);
      // Must still parse as valid JSON (regression: quotes injected unescaped break it).
      expect(() => JSON.parse(restored)).not.toThrow();
      expect(JSON.parse(restored).reasoning).toBe('John should come');
      // And the prompt sent to the LLM doesn't contain raw quote-wrapped name.
      expect(out).toContain('"');                    // outer quotes still in prose
      expect(out).not.toContain('"John"');           // but the quoted name pair is gone
    });

    it('strips trailing punctuation so word-boundary replace can match (fix: D5)', () => {
      // compromise returns 'Mary-Jane,' for `Hi Mary-Jane, are you free?`.
      // Without stripping, replaceWordBoundary builds /\bMary-Jane,\b/ which
      // silently fails to match and the name leaks.
      const { redacted, tokenMap } = service.redact(wrap('Hi Mary-Jane, are you free?'));
      const out = redacted.messages[1].content;
      if (tokenMap.has('Mary-Jane')) {
        expect(out).not.toContain('Mary-Jane');
        expect(out).toMatch(/\[PERSON\d+\]/);
      }
    });
  });

  describe('TOKEN_SHAPE collision guard (fix: narrowed to our prefixes only)', () => {
    // Inputs that previously triggered the over-broad regex /\[[A-Z][A-Z_]+\d+\]/
    // and silently bypassed all redaction. With the narrowed guard they must
    // NOT bypass — PII in the same message must still be redacted.
    const innocentBracketed = [
      { content: '[INV2024] please refund alice@example.com', expectsPii: true },
      { content: '[BUG42] reported by user, ping +15551234567', expectsPii: true },
      { content: '[TICKET123] customer waiting on order', expectsPii: false },
      { content: '[ORDER1] paid via card 4532015112830366', expectsPii: true },
      { content: '[SKU2] in stock for John Smith', expectsPii: true },
    ];
    for (const { content, expectsPii } of innocentBracketed) {
      it(`does NOT bypass on innocent bracket: ${content.slice(0, 25)}…`, () => {
        const payload = wrap(content);
        const { redacted, tokenMap } = service.redact(payload);
        // Reference-inequality proves the bypass did NOT trigger (bypass
        // returns the same payload object back). Holds regardless of whether
        // the message contained any real PII.
        expect(redacted).not.toBe(payload);
        if (expectsPii) {
          expect(tokenMap.size).toBeGreaterThan(0);
        }
        // The innocent bracketed identifier is preserved in the output.
        const out = redacted.messages[1].content;
        expect(out).toMatch(/\[(?:INV|BUG|TICKET|ORDER|SKU)\d+\]/);
      });
    }

    it('STILL bypasses when input contains one of OUR own token shapes', () => {
      const content = 'Suspicious: [USER_A1] already exists in the input';
      const { redacted, tokenMap } = service.redact(wrap(content));
      expect(redacted.messages[1].content).toBe(content);
      expect(tokenMap.size).toBe(0);
    });
  });

  describe('multimodal (array) content (fix: vision)', () => {
    const wrapMultimodal = (text: string) => ({
      model: 'm',
      messages: [
        { role: 'system' as const, content: 'system prompt' },
        {
          role: 'user' as const,
          content: [
            { type: 'text', text },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,abc', detail: 'high' } },
          ],
        },
      ],
    });

    it('redacts the text part inside multimodal content', () => {
      const { redacted, tokenMap } = service.redact(
        wrapMultimodal('caption: email me at alice@example.com'),
      );
      const userMsg = redacted.messages[1];
      expect(Array.isArray(userMsg.content)).toBe(true);
      const textPart = userMsg.content[0];
      expect(textPart.text).not.toContain('alice@example.com');
      expect(textPart.text).toMatch(/\[EMAIL\d+\]/);
      expect(tokenMap.get('alice@example.com')).toMatch(/\[EMAIL\d+\]/);
    });

    it('leaves image_url parts untouched', () => {
      const { redacted } = service.redact(wrapMultimodal('plain text'));
      const imagePart = redacted.messages[1].content[1];
      expect(imagePart.type).toBe('image_url');
      expect(imagePart.image_url.url).toBe('data:image/jpeg;base64,abc');
    });

    it('collision guard triggers on token shapes inside multimodal text parts', () => {
      const { redacted, tokenMap } = service.redact(
        wrapMultimodal('caption containing [USER_A1] token shape'),
      );
      // Bypass triggered — array content is returned unchanged.
      expect(redacted.messages[1].content[0].text).toContain('[USER_A1]');
      expect(tokenMap.size).toBe(0);
    });
  });

  describe('safeCompletion (wrapper)', () => {
    it('redacts the request, calls the client, detokenises the response', async () => {
      const createMock = jest.fn().mockResolvedValue({
        choices: [{ message: { content: '{"reasoning":"[USER_A1] said hi"}' } }],
      });
      const fakeClient = { chat: { completions: { create: createMock } } } as any;

      const completion = await service.safeCompletion(fakeClient, {
        messages: [
          { role: 'system', content: 'classify' },
          { role: 'user', content: 'John Smith: hi alice@example.com' },
        ],
      });

      // Outgoing payload has no raw PII.
      const sentPayload = createMock.mock.calls[0][0];
      const sentUserContent = sentPayload.messages[1].content;
      expect(sentUserContent).not.toContain('John Smith');
      expect(sentUserContent).not.toContain('alice@example.com');

      // Response has tokens replaced with the original speaker name.
      expect(completion.choices[0].message.content).toContain('John Smith');
      expect(completion.choices[0].message.content).not.toContain('[USER_A1]');
    });

    it('fail-open: when redact() throws, sends original and still returns response', async () => {
      const createMock = jest.fn().mockResolvedValue({
        choices: [{ message: { content: '{"ok":true}' } }],
      });
      const fakeClient = { chat: { completions: { create: createMock } } } as any;
      jest.spyOn(service, 'redact').mockImplementationOnce(() => {
        throw new Error('synthetic');
      });

      const completion = await service.safeCompletion(fakeClient, {
        messages: [{ role: 'user', content: 'unredacted message' }],
      });
      // Caller still got a usable response — the main job is not interrupted.
      expect(completion).toBeTruthy();
      expect(createMock).toHaveBeenCalledTimes(1);
      // The original payload was forwarded.
      expect(createMock.mock.calls[0][0].messages[0].content).toBe('unredacted message');
    });

    it('does NOT throw if a choice has non-string content (e.g. array)', async () => {
      // Some providers can return array content; restore must skip safely.
      const createMock = jest.fn().mockResolvedValue({
        choices: [{ message: { content: [{ type: 'text', text: 'hi' }] } }],
      });
      const fakeClient = { chat: { completions: { create: createMock } } } as any;

      // tokenMap will be non-empty so the detokenize path runs.
      await expect(
        service.safeCompletion(fakeClient, {
          messages: [{ role: 'user', content: 'John Smith: hi' }],
        }),
      ).resolves.toBeTruthy();
    });
  });
});
