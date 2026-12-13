/**
 * Export labeled eval cases from the production database into golden JSONL.
 *
 * Source of labels: Detection.userFeedback set by parents in the dashboard —
 *   'FALSE_POSITIVE' → expected: null   (the model was wrong)
 *   'CORRECT'        → expected: <category> (the model was right)
 * Unreviewed detections carry no ground truth and are skipped.
 *
 * This is the feedback-loop half of P0 in
 * docs/ANALYSIS_ACCURACY_IMPROVEMENT_PLAN.md: parent feedback stops being
 * dead data and becomes eval coverage. Review the exported lines before
 * appending them to eval/golden/ — parent labels are noisy.
 *
 * Usage (from apps/worker, DATABASE_URL pointing at the family app.db):
 *   pnpm eval:export                       # prints JSONL to stdout
 *   pnpm eval:export -- --out eval/golden/from-feedback.jsonl
 *   pnpm eval:export -- --feedback FALSE_POSITIVE   # only false positives
 */
import { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GoldenCase, GoldenContextMessage } from '../eval/dataset';

function parseContext(raw: string): GoldenContextMessage[] | undefined {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    const msgs = parsed
      .map((m: any) => ({
        senderName: String(m?.senderName ?? m?.sender ?? 'Contact'),
        content: String(m?.content ?? m?.text ?? ''),
      }))
      .filter((m) => m.content.length > 0);
    return msgs.length > 0 ? msgs : undefined;
  } catch {
    return undefined;
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const outPath = get('--out');
  const feedbackFilter = get('--feedback'); // CORRECT | FALSE_POSITIVE

  const prisma = new PrismaClient();
  const detections = await prisma.detection.findMany({
    where: {
      userFeedback: feedbackFilter ? feedbackFilter : { not: null },
    },
    include: { Message: true },
    orderBy: { createdAt: 'asc' },
  });

  // Detection has no language column; the account's UI language is the best
  // available signal for which prompt variant the message hits in production.
  const accountIds = [...new Set(detections.map((d) => d.accountId))];
  const configs = await prisma.appConfig.findMany({
    where: { accountId: { in: accountIds } },
    select: { accountId: true, language: true },
  });
  const languageByAccount = new Map(configs.map((c) => [c.accountId, c.language]));

  const lines: string[] = [];
  for (const d of detections) {
    if (!d.Message?.content) continue;
    const goldenCase: GoldenCase = {
      id: `feedback-${d.id}`,
      language: languageByAccount.get(d.accountId) ?? 'en',
      text: d.Message.content,
      expected: d.userFeedback === 'FALSE_POSITIVE' ? null : d.category,
      context: parseContext(d.contextMessages),
      source: 'feedback',
      notes:
        `userFeedback=${d.userFeedback} modelConfidence=${d.confidence} ` +
        `promptVersion=${d.promptVersion ?? 'unknown'}`,
    };
    lines.push(JSON.stringify(goldenCase));
  }

  await prisma.$disconnect();

  if (lines.length === 0) {
    console.error('No reviewed detections found (userFeedback is null everywhere).');
    return;
  }
  if (outPath) {
    writeFileSync(resolve(outPath), lines.join('\n') + '\n');
    console.error(`Wrote ${lines.length} labeled case(s) to ${resolve(outPath)}`);
  } else {
    console.log(lines.join('\n'));
    console.error(`\n${lines.length} labeled case(s). Review before adding to eval/golden/.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
