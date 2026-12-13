# Analysis Eval Harness

Measure text harm classification against labeled synthetic cases before shipping a prompt or model change. The harness calls `LLMService.analyzeText` with the current production prompt and configured OpenRouter model. Run a disposable evaluation with synthetic inputs.

## Run

From `apps/worker` (needs `.env` with `OPENROUTER_API_KEY`):

```bash
pnpm eval:harm                                   # full golden set
pnpm eval:harm --languages he                 # Hebrew only
pnpm eval:harm --limit 10 --concurrency 2     # cheap smoke run
pnpm eval:harm --threshold 70                 # production confidence gate (default)
```

Output: per-category precision/recall/F1 tables (overall + per language),
benign false-flag rate, misclassified case ids, and a full JSON report under
`eval/results/` (git-ignored) stamped with model + prompt versions.

Set `ANALYSIS_ESCALATION_MODEL` to evaluate the two-stage screen and escalation path. Run with the variable unset to measure screening alone. Requests draw from your OpenRouter credits. Cost depends on model selection, context length, and how many cases escalate.

## Golden dataset (`eval/golden/*.jsonl`)

One JSON object per line:

```json
{"id":"he-threat-001","language":"he","text":"...","expected":"THREATS_VIOLENCE","context":[{"senderName":"...","content":"..."}],"source":"seed","notes":"..."}
```

- `expected` — a `HarmCategory` name, or `null` for benign / hard-negative cases.
- `context` — optional prior messages (oldest first), the exact shape
  `analyzeText()` consumes. `RUDE_DISRESPECTFUL` cases need ≥ 20 context
  messages or they can never score (production gate).
- `source` records how a case was written, for example `seed` or `hard-negative`.

Hard negatives are the point of this dataset: Hebrew/Russian/English hyperbole
("אני אהרוג אותך" between friends), gaming trash talk, skull-emoji slang, song
lyrics, mild expletives — the cases where cheap models false-flag.

### Learning from reviewed detections

On an authorized local instance, the export tool can write reviewed cases to a private directory outside the checkout. It requires `DATABASE_URL` and includes original message text, context, and detection IDs when available.

```bash
pnpm eval:export --out /path/to/private/feedback.jsonl
```

Write new synthetic cases that preserve the classification boundary without carrying over names, quotes, identifiers, or private context. Commit only the synthetic cases. Keep raw exports and reports derived from private data out of the repository and pull requests.

## Workflow for prompt/model changes

1. Run `pnpm eval:harm` on `main` → baseline report (note the JSON file).
2. Apply the prompt/model change (bump `PROMPT_VERSIONS` in
   `prompt-generator.service.ts`).
3. Re-run. Compare per-category recall (must not regress) and benign
   false-flag rate / precision (should improve).
4. Summarize the results in the pull request. Share reports only for synthetic datasets.
