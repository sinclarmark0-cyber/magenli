/**
 * Text-harm analysis eval harness (P0 of docs/ANALYSIS_ACCURACY_IMPROVEMENT_PLAN.md).
 *
 * Runs the REAL production analysis path (PromptGeneratorService prompt,
 * LLMService.analyzeText, configured model via OpenRouter) against the
 * labeled golden dataset and reports precision/recall/F1 per category x
 * language, stamped with the prompt version and model, so every prompt or
 * model change can be benchmarked before rollout.
 *
 * Usage (from apps/worker, .env must provide OPENROUTER_API_KEY):
 *   pnpm eval:harm                                  # full golden set
 *   pnpm eval:harm -- --languages he,ru             # subset by language
 *   pnpm eval:harm -- --limit 20 --concurrency 2    # quick smoke run
 *   pnpm eval:harm -- --dataset eval/golden --threshold 70 --out eval/results
 *
 * Results: console summary + JSON report under eval/results/ (git-ignored).
 */
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LLMService } from '../services/llm.service';
import { ApiErrorHandlerService } from '../services/api-error-handler.service';
import { PromptGeneratorService, PROMPT_VERSIONS } from '../services/prompt-generator.service';
import { OpenRouterClientService } from '../services/openrouter-client.service';
import { BudgetGuardService } from '../services/budget-guard.service';
import { PiiRedactorService } from '../services/pii-redactor.service';
import { EscalationPolicyService } from '../services/escalation-policy.service';
import { PrismaService } from '../database/prisma.service';
import { loadGoldenCases, GoldenCase } from '../eval/dataset';
import {
  computeMetrics,
  groupByLanguage,
  EvalOutcome,
  MetricsReport,
} from '../eval/metrics';

// The eval never persists anything — BudgetGuardService's BudgetState
// bookkeeping is a no-op here. A catch-all proxy keeps the real LLM call path
// intact without dragging the SQLite database into the harness.
const prismaStub = new Proxy(
  {},
  {
    get: () =>
      new Proxy(() => undefined, {
        get: () => async () => null,
        apply: async () => null,
      }),
  },
);

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' })],
  providers: [
    LLMService,
    ApiErrorHandlerService,
    PromptGeneratorService,
    OpenRouterClientService,
    BudgetGuardService,
    PiiRedactorService,
    EscalationPolicyService,
    { provide: PrismaService, useValue: prismaStub },
  ],
})
class EvalModule {}

interface CliArgs {
  dataset: string;
  out: string;
  threshold: number;
  concurrency: number;
  limit?: number;
  languages?: Set<string>;
}

function parseArgs(argv: string[]): CliArgs {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    dataset: get('--dataset') ?? 'eval/golden',
    out: get('--out') ?? 'eval/results',
    threshold: Number(get('--threshold') ?? 70),
    concurrency: Number(get('--concurrency') ?? 3),
    limit: get('--limit') ? Number(get('--limit')) : undefined,
    languages: get('--languages')
      ? new Set(get('--languages')!.split(',').map((s) => s.trim()))
      : undefined,
  };
}

async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

const pct = (v: number | null): string =>
  v === null ? '   —' : `${(v * 100).toFixed(1).padStart(5)}%`;

function printReport(title: string, report: MetricsReport): void {
  console.log(`\n━━━ ${title} (n=${report.total}) ━━━`);
  console.log(
    'category'.padEnd(22) +
      'support'.padStart(8) +
      'tp'.padStart(5) +
      'fp'.padStart(5) +
      'fn'.padStart(5) +
      '  precision   recall       f1',
  );
  for (const c of report.perCategory) {
    console.log(
      c.category.padEnd(22) +
        String(c.support).padStart(8) +
        String(c.tp).padStart(5) +
        String(c.fp).padStart(5) +
        String(c.fn).padStart(5) +
        `   ${pct(c.precision)}   ${pct(c.recall)}   ${pct(c.f1)}`,
    );
  }
  console.log(
    `macro: precision ${pct(report.macroPrecision)}  recall ${pct(report.macroRecall)}  ` +
      `f1 ${pct(report.macroF1)}  |  exact-match ${pct(report.exactMatchAccuracy)}  |  ` +
      `benign false-flag ${pct(report.benignFalseFlagRate)} (${report.benignFalseFlags}/${report.benignTotal})`,
  );
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const datasetPath = resolve(args.dataset);

  const { cases, warnings } = loadGoldenCases(datasetPath);
  for (const w of warnings) console.warn(`WARN ${w}`);

  let selected: GoldenCase[] = args.languages
    ? cases.filter((c) => args.languages!.has(c.language))
    : cases;
  if (args.limit) selected = selected.slice(0, args.limit);
  if (selected.length === 0) {
    throw new Error('No golden cases selected — check --dataset/--languages/--limit');
  }

  const app = await NestFactory.createApplicationContext(EvalModule, {
    logger: ['error', 'warn'],
  });
  const llm = app.get(LLMService);

  const model =
    process.env.OPENROUTER_TEXT_MODEL_PRIMARY ?? 'magenli-text-primary';
  console.log(
    `Evaluating ${selected.length} cases | model=${model} | ` +
      `promptVersion=textHarm:${PROMPT_VERSIONS.textHarm} | threshold=${args.threshold} | ` +
      `concurrency=${args.concurrency}`,
  );

  const startedAt = Date.now();
  const errors: Array<{ id: string; error: string }> = [];
  let done = 0;

  const outcomes = (
    await runPool(selected, args.concurrency, async (c): Promise<EvalOutcome | null> => {
      try {
        const result = await llm.analyzeText(c.text, c.context ?? [], 'eval-harness');
        return {
          id: c.id,
          language: c.language,
          expected: c.expected,
          predicted: result.category,
          confidence: result.confidence,
        };
      } catch (e: any) {
        errors.push({ id: c.id, error: e.message });
        return null;
      } finally {
        done++;
        if (done % 25 === 0 || done === selected.length) {
          process.stdout.write(`\r${done}/${selected.length} analyzed…`);
        }
      }
    })
  ).filter((o): o is EvalOutcome => o !== null);
  console.log();

  const overall = computeMetrics(outcomes, args.threshold);
  printReport('OVERALL', overall);

  const byLanguage: Record<string, MetricsReport> = {};
  for (const [language, group] of groupByLanguage(outcomes)) {
    byLanguage[language] = computeMetrics(group, args.threshold);
    printReport(`language: ${language}`, byLanguage[language]);
  }

  if (errors.length > 0) {
    console.warn(
      `\n${errors.length} case(s) errored and were EXCLUDED from metrics:` +
        errors
          .slice(0, 10)
          .map((e) => `\n  ${e.id}: ${e.error}`)
          .join('') +
        (errors.length > 10 ? `\n  …and ${errors.length - 10} more` : ''),
    );
  }

  // Misclassification drill-down — the raw material for prompt iteration.
  const misses = outcomes.filter(
    (o) =>
      o.expected !==
      (o.predicted !== null && o.confidence >= args.threshold ? o.predicted : null),
  );
  if (misses.length > 0) {
    console.log(`\n${misses.length} misclassified case id(s): ${misses.map((m) => m.id).join(', ')}`);
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  mkdirSync(resolve(args.out), { recursive: true });
  const reportPath = join(resolve(args.out), `eval-${timestamp}.json`);
  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
        config: {
          model,
          fallbackModel: process.env.OPENROUTER_TEXT_MODEL_FALLBACK ?? 'magenli-text-fallback',
          promptVersions: PROMPT_VERSIONS,
          threshold: args.threshold,
          dataset: datasetPath,
          languages: args.languages ? [...args.languages] : 'all',
          limit: args.limit ?? null,
        },
        totals: { cases: selected.length, analyzed: outcomes.length, errors: errors.length },
        overall,
        byLanguage,
        outcomes,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(`\nFull report written to ${reportPath}`);

  await app.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
