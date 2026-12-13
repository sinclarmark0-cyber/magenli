import { Injectable, Logger } from '@nestjs/common';
import nlp from 'compromise';
import type OpenAI from 'openai';

export type TokenMap = Map<string, string>;

export interface RedactResult {
  redacted: any;
  tokenMap: TokenMap;
}

interface PatternDef {
  name: string;
  regex: RegExp;
  validator?: (m: string) => boolean;
}

const PATTERNS: PatternDef[] = [
  // WhatsApp JID: 15551234567@s.whatsapp.net or @g.us — MUST run before EMAIL
  // (otherwise the email regex consumes the @ and produces a false positive).
  { name: 'USER_ID', regex: /\b\d{8,15}@[sg]\.(?:whatsapp\.net|us)\b/g },
  { name: 'EMAIL', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  // E.164 international: +15551234567 (must have leading +, 8-15 digits)
  { name: 'PHONE', regex: /\+\d[\d\s().-]{7,18}\d/g },
  // Common US-style: (555) 555-1234, 555-555-1234, 555.555.1234
  { name: 'PHONE', regex: /\b\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g },
  // IBAN: 2 letters + 2 digits + 4-30 alphanumerics
  { name: 'IBAN', regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{8,30}\b/g },
  // Credit card candidates (Luhn-validated below)
  { name: 'CARD', regex: /\b(?:\d[\s-]?){13,19}\b/g, validator: luhnCheck },
  { name: 'URL', regex: /\bhttps?:\/\/[^\s)\]]+/g },
  { name: 'IP', regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g },
];

// All token prefixes minted by getOrCreateToken. Keep in sync — anything not
// in this list won't be detected by the collision guard.
const TOKEN_PREFIXES = [
  'USER_A', 'USER_ID', 'GROUP_C', 'PERSON',
  'EMAIL', 'PHONE', 'CARD', 'IBAN', 'URL', 'IP',
] as const;

// Collision guard: only matches strings shaped like OUR actual tokens. A user
// message containing innocent bracketed identifiers ([INV2024], [BUG42], etc.)
// must NOT bypass redaction.
const TOKEN_SHAPE = new RegExp(`\\[(?:${TOKEN_PREFIXES.join('|')})\\d+\\]`);

// Single-word prompt boilerplate that often appears as "Word:" at the start of
// a line. These look like speaker names by surface form but are template text.
const SPEAKER_BLOCKLIST: ReadonlySet<string> = new Set([
  'conversation', 'context', 'note', 'notes', 'subject', 'analysis',
  'summary', 'message', 'messages', 'current', 'previous', 'response',
  'responses', 'reply', 'replies', 'system', 'user', 'assistant',
  'example', 'examples', 'output', 'input', 'instruction', 'instructions',
  'rules', 'task', 'reasoning', 'category', 'confidence', 'translation',
  'transcription', 'transcript', 'metadata', 'header', 'footer', 'topic',
  'topics', 'sentiment', 'mood', 'patterns', 'pattern',
]);

@Injectable()
export class PiiRedactorService {
  private readonly logger = new Logger(PiiRedactorService.name);

  redact(payload: any): RedactResult {
    const tokenMap: TokenMap = new Map();

    if (!payload || !Array.isArray(payload.messages)) {
      return { redacted: payload, tokenMap };
    }

    // Token-collision guard: if any content already contains a token-shaped string,
    // bail out so restore() can't accidentally over-replace. Walks both string and
    // array (multimodal) content shapes.
    for (const msg of payload.messages) {
      if (this.containsTokenShape(msg?.content)) {
        return { redacted: payload, tokenMap };
      }
    }

    const redactedMessages = payload.messages.map((msg: any) => {
      if (!msg) return msg;
      // System prompts are author-controlled and contain no user PII; leave intact.
      if (msg.role === 'system') return msg;
      if (typeof msg.content === 'string') {
        return { ...msg, content: this.redactContent(msg.content, tokenMap) };
      }
      // Multimodal (vision) content: array of {type:'text'|'image_url', ...} parts.
      // Redact every text part; leave image parts untouched.
      if (Array.isArray(msg.content)) {
        const redactedParts = msg.content.map((part: any) => {
          if (part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string') {
            return { ...part, text: this.redactContent(part.text, tokenMap) };
          }
          return part;
        });
        return { ...msg, content: redactedParts };
      }
      return msg;
    });

    return {
      redacted: { ...payload, messages: redactedMessages },
      tokenMap,
    };
  }

  /**
   * Wraps client.chat.completions.create() with PII redaction. Tokenises user
   * PII before the request and detokenises tokens in the response. Designed
   * never to interfere with the main job: any failure in redact/restore is
   * caught, logged once, and the original payload/response is used.
   *
   * Use from any service that calls the OpenAI client — keeps the redaction
   * boundary in one place.
   */
  async safeCompletion(client: OpenAI, params: any): Promise<any> {
    let redacted: any = params;
    let tokenMap: TokenMap = new Map();
    try {
      const result = this.redact(params);
      redacted = result.redacted;
      tokenMap = result.tokenMap;
    } catch (err: any) {
      this.logger.warn(`pii redaction failed (${err?.name || 'Error'}), sending unredacted`);
    }

    const completion = await client.chat.completions.create(redacted);

    if (tokenMap.size > 0) {
      try {
        for (const choice of completion.choices ?? []) {
          if (choice?.message && typeof choice.message.content === 'string') {
            choice.message.content = this.restore(choice.message.content, tokenMap);
          }
        }
      } catch (err: any) {
        this.logger.warn(`pii detokenize failed (${err?.name || 'Error'})`);
      }
    }

    return completion;
  }

  private containsTokenShape(content: any): boolean {
    if (typeof content === 'string') return TOKEN_SHAPE.test(content);
    if (Array.isArray(content)) {
      return content.some(
        (p) => p && typeof p === 'object' && typeof p.text === 'string' && TOKEN_SHAPE.test(p.text),
      );
    }
    return false;
  }

  restore(text: string, tokenMap: TokenMap): string {
    if (!text || tokenMap.size === 0) return text;
    // Build token → original entries and sort by token length descending so that
    // [USER_A10] is replaced before [USER_A1] (prefix-safe).
    const entries: Array<[string, string]> = [];
    for (const [original, token] of tokenMap) {
      entries.push([token, original]);
    }
    entries.sort((a, b) => b[0].length - a[0].length);
    let result = text;
    for (const [token, original] of entries) {
      // split/join is safer than regex with arbitrary token strings.
      result = result.split(token).join(original);
    }
    return result;
  }

  private redactContent(content: string, tokenMap: TokenMap): string {
    // Pre-pass: extract person names from the ORIGINAL text via NER, so the
    // token strings we inject later (e.g. [USER_A1]) don't confuse the tagger.
    const persons = this.extractPersons(content);

    // Stage 1: speaker pattern at the start of a line — "Name: ..." or "Name (Group): ..."
    let result = content
      .split('\n')
      .map((line) => this.redactSpeakerLine(line, tokenMap))
      .join('\n');

    // Stage 2a: structured PII (regex-based, deterministic)
    for (const { name, regex, validator } of PATTERNS) {
      result = result.replace(regex, (match) => {
        if (validator && !validator(match)) return match;
        return this.getOrCreateToken(match, name, tokenMap);
      });
    }

    // Stage 2b: free-text person names from the NER pre-pass. Replace longest
    // first so "John Smith" is consumed before "John". Only mint a new token if
    // the name actually appears in the remaining text — otherwise we'd pollute
    // the tokenMap with unused entries (e.g. "John" after "John Smith" was
    // already replaced as a speaker).
    const sortedPersons = [...new Set(persons)].sort((a, b) => b.length - a.length);
    for (const person of sortedPersons) {
      if (person.trim().length < 2) continue;
      if (!result.includes(person)) continue;
      const existing = tokenMap.get(person);
      const token = existing ?? this.getOrCreateToken(person, 'PERSON', tokenMap);
      result = this.replaceWordBoundary(result, person, token);
    }

    return result;
  }

  private redactSpeakerLine(line: string, tokenMap: TokenMap): string {
    // Several formats are used across LLMService prompts:
    //  1. "[N] Name (Group at TIMESTAMP): rest"   — analyzeUserInsights
    //  2. "[Name]: rest"                           — analyzeBehavioralPatterns
    //  3. "Name (Group): rest"                     — (generic)
    //  4. "Name: rest"                             — analyzeText context block,
    //                                                summarizeTopics, etc.
    // Try forms 1 → 2 → 3/4 in order. Each form delegates name validity to
    // looksLikeSpeakerName().

    // Form 1: "[N] Name (...): rest"
    let m = line.match(/^(\[\d+\])\s+([^:\n([\]]{1,80}?)(\s+\(([^)]{1,200})\))?:\s?(.*)$/);
    if (m) {
      const indexPart = m[1];
      const rawName = m[2].trim();
      const parenInner = m[4]?.trim();
      const rest = m[5];
      if (this.looksLikeSpeakerName(rawName)) {
        const speakerToken = this.getOrCreateToken(rawName, 'USER_A', tokenMap);
        let prefix = `${indexPart} ${speakerToken}`;
        if (parenInner) {
          // "Group at TIMESTAMP" — split on the first " at " to isolate the group
          // name; leave the timestamp tail untouched (out of redaction scope).
          const atMatch = parenInner.match(/^(.+?)\s+at\s+(.+)$/);
          const groupCandidate = atMatch ? atMatch[1].trim() : parenInner;
          const tail = atMatch ? ` at ${atMatch[2]}` : '';
          if (this.looksLikeSpeakerName(groupCandidate)) {
            const groupToken = this.getOrCreateToken(groupCandidate, 'GROUP_C', tokenMap);
            prefix += ` (${groupToken}${tail})`;
          } else {
            prefix += ` (${parenInner})`;
          }
        }
        return `${prefix}: ${rest}`;
      }
    }

    // Form 2: "[Name]: rest"
    m = line.match(/^\[([^\]\n]{1,80})\]:\s?(.*)$/);
    if (m) {
      const rawName = m[1].trim();
      const rest = m[2];
      if (this.looksLikeSpeakerName(rawName)) {
        const speakerToken = this.getOrCreateToken(rawName, 'USER_A', tokenMap);
        return `[${speakerToken}]: ${rest}`;
      }
    }

    // Forms 3 + 4: "Name: rest" or "Name (Group): rest"
    m = line.match(/^([^:\n]{1,80}?)(\s+\(([^)]{1,80})\))?:\s?(.*)$/);
    if (m) {
      const rawName = m[1].trim();
      const rawGroup = m[3]?.trim();
      const rest = m[4];
      if (this.looksLikeSpeakerName(rawName)) {
        const speakerToken = this.getOrCreateToken(rawName, 'USER_A', tokenMap);
        if (rawGroup && this.looksLikeSpeakerName(rawGroup)) {
          const groupToken = this.getOrCreateToken(rawGroup, 'GROUP_C', tokenMap);
          return `${speakerToken} (${groupToken}): ${rest}`;
        }
        return `${speakerToken}: ${rest}`;
      }
    }

    return line;
  }

  /**
   * Heuristic: only treat a leading "Foo:" as a speaker if it looks like a proper
   * name. Rules:
   *  - 2–80 characters, no URL/bracket characters.
   *  - 1–4 space-separated words.
   *  - Every word must start with an uppercase Latin/Cyrillic letter, OR be a
   *    Hebrew word (Hebrew has no case). This rejects sentence-shaped strings
   *    like "Previous messages for context" where intermediate words are lower.
   *  - Must contain at least one lowercase letter (excludes ALL-CAPS headers
   *    like "CURRENT MESSAGE TO ANALYZE") — unless the candidate is Hebrew.
   *  - Single-word candidates are checked against a blocklist of common prompt
   *    boilerplate ("conversation", "context", "summary", …).
   */
  private looksLikeSpeakerName(s: string): boolean {
    const trimmed = s.trim();
    if (trimmed.length < 2 || trimmed.length > 80) return false;
    if (/[<>{}[\]/\\=?&]/.test(trimmed)) return false;
    const words = trimmed.split(/\s+/);
    if (words.length > 4) return false;
    for (const word of words) {
      if (/[֐-׿]/.test(word)) continue;
      if (!/^[A-ZЀ-Я]/.test(word)) return false;
    }
    const hasHebrew = /[֐-׿]/.test(trimmed);
    const hasLower = /[a-zа-џ]/.test(trimmed);
    if (!hasHebrew && !hasLower) return false;
    if (words.length === 1 && SPEAKER_BLOCKLIST.has(words[0].toLowerCase())) return false;
    return true;
  }

  private extractPersons(text: string): string[] {
    try {
      const doc = nlp(text);
      const raw = (doc.people().out('array') as string[]) || [];
      // compromise frequently emits names with surrounding quote chars (e.g.
      // `"John"` from `Tell "John" to come`) or trailing punctuation (e.g.
      // `Mary-Jane,` from `Hi Mary-Jane, ...`). Both are dangerous:
      //  - Surrounding quotes get re-injected on restore() into a JSON string
      //    field, breaking JSON.parse downstream.
      //  - Trailing punctuation defeats the `\bName,\b` word-boundary replace
      //    so the name silently never gets replaced.
      // Strip both, then drop anything still containing JSON-breaking chars.
      return raw
        .map((p) => p.replace(/^[\s'"`]+|[\s,.;:!?'"`]+$/g, ''))
        .filter((p) => p.length >= 2 && !/["\\\n\r\t]/.test(p));
    } catch (err) {
      this.logger.warn(`compromise NER skipped (${(err as Error).name})`);
      return [];
    }
  }

  private getOrCreateToken(value: string, prefix: string, map: TokenMap): string {
    const existing = map.get(value);
    if (existing) return existing;
    let count = 0;
    for (const t of map.values()) {
      if (t.startsWith(`[${prefix}`)) count++;
    }
    const token = `[${prefix}${count + 1}]`;
    map.set(value, token);
    return token;
  }

  private replaceWordBoundary(haystack: string, needle: string, token: string): string {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // \b is ASCII-only; for non-ASCII names (Hebrew, Cyrillic) fall back to split/join,
    // which is good enough — false positives in the middle of words are unlikely with
    // multi-character person names.
    if (/[֐-׿Ѐ-ӿ]/.test(needle)) {
      return haystack.split(needle).join(token);
    }
    return haystack.replace(new RegExp(`\\b${escaped}\\b`, 'g'), token);
  }
}

function luhnCheck(s: string): boolean {
  const digits = s.replace(/[\s-]/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}
