/**
 * Golden dataset loading for the analysis eval harness.
 *
 * Format: JSONL files (one JSON object per line) under eval/golden/.
 * Each case carries the exact inputs analyzeText() receives plus the expected
 * label, so the harness exercises the real production prompt path.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { HarmCategory } from '../shared/prisma-types';

export interface GoldenContextMessage {
  senderName: string;
  content: string;
}

export interface GoldenCase {
  /** Unique within the dataset, e.g. "he-threat-001". */
  id: string;
  language: string;
  /** The message under analysis. */
  text: string;
  /** HarmCategory name, or null for benign / hard-negative cases. */
  expected: string | null;
  /** Prior chat messages, oldest first — same shape analyzeText() consumes. */
  context?: GoldenContextMessage[];
  /** Provenance: seed | hard-negative | feedback | production. */
  source: string;
  notes?: string;
}

const VALID_CATEGORIES = new Set<string>(Object.values(HarmCategory));

/** RUDE_DISRESPECTFUL is only evaluated with >= 20 context messages (llm.service.ts). */
export const RUDE_CONTEXT_MIN = 20;

export interface LoadResult {
  cases: GoldenCase[];
  warnings: string[];
}

export function parseGoldenLine(
  line: string,
  origin: string,
): GoldenCase {
  let raw: any;
  try {
    raw = JSON.parse(line);
  } catch (e: any) {
    throw new Error(`${origin}: invalid JSON — ${e.message}`);
  }
  if (typeof raw.id !== 'string' || raw.id.length === 0) {
    throw new Error(`${origin}: missing string "id"`);
  }
  if (typeof raw.language !== 'string' || raw.language.length === 0) {
    throw new Error(`${origin} (${raw.id}): missing string "language"`);
  }
  if (typeof raw.text !== 'string' || raw.text.length === 0) {
    throw new Error(`${origin} (${raw.id}): missing string "text"`);
  }
  if (raw.expected !== null && !VALID_CATEGORIES.has(raw.expected)) {
    throw new Error(
      `${origin} (${raw.id}): "expected" must be null or one of ${[...VALID_CATEGORIES].join(', ')}`,
    );
  }
  if (raw.context !== undefined) {
    if (!Array.isArray(raw.context)) {
      throw new Error(`${origin} (${raw.id}): "context" must be an array`);
    }
    for (const msg of raw.context) {
      if (typeof msg?.senderName !== 'string' || typeof msg?.content !== 'string') {
        throw new Error(
          `${origin} (${raw.id}): context entries need string senderName and content`,
        );
      }
    }
  }
  if (typeof raw.source !== 'string' || raw.source.length === 0) {
    throw new Error(`${origin} (${raw.id}): missing string "source"`);
  }
  return {
    id: raw.id,
    language: raw.language,
    text: raw.text,
    expected: raw.expected,
    context: raw.context,
    source: raw.source,
    notes: raw.notes,
  };
}

/** Load every .jsonl file in a directory (or a single file path). */
export function loadGoldenCases(path: string): LoadResult {
  const files = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((f) => f.endsWith('.jsonl'))
        .sort()
        .map((f) => join(path, f))
    : [path];

  if (files.length === 0) {
    throw new Error(`No .jsonl files found under ${path}`);
  }

  const cases: GoldenCase[] = [];
  const warnings: string[] = [];
  const seenIds = new Set<string>();

  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.length === 0 || trimmed.startsWith('//')) return;
      const origin = `${file}:${idx + 1}`;
      const c = parseGoldenLine(trimmed, origin);
      if (seenIds.has(c.id)) {
        throw new Error(`${origin}: duplicate case id "${c.id}"`);
      }
      seenIds.add(c.id);
      if (
        c.expected === HarmCategory.RUDE_DISRESPECTFUL &&
        (c.context?.length ?? 0) < RUDE_CONTEXT_MIN
      ) {
        warnings.push(
          `${origin} (${c.id}): RUDE_DISRESPECTFUL needs >= ${RUDE_CONTEXT_MIN} context messages ` +
            `to be evaluable — this case can never score a true positive`,
        );
      }
      cases.push(c);
    });
  }

  return { cases, warnings };
}
