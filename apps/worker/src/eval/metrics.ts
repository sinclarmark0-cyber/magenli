/**
 * Pure metric computation for the analysis eval harness.
 *
 * Multi-class precision/recall/F1 over harm categories, with `null` as the
 * benign (no-detection) class. Kept free of I/O and NestJS so it is trivially
 * unit-testable and reusable by future vision/behavioral eval runners.
 */

/** A harm category name, or null for "benign / no detection". */
export type EvalLabel = string | null;

export interface EvalOutcome {
  id: string;
  language: string;
  expected: EvalLabel;
  /** Raw model output before thresholding. */
  predicted: EvalLabel;
  /** Model confidence 0-100 for the predicted category (0 when predicted is null). */
  confidence: number;
}

export interface CategoryMetrics {
  category: string;
  tp: number;
  fp: number;
  fn: number;
  /** Number of golden items whose expected label is this category. */
  support: number;
  /** tp/(tp+fp); null when the model never predicted this category. */
  precision: number | null;
  /** tp/support; null when the dataset has no items for this category. */
  recall: number | null;
  /** Harmonic mean; null when either component is null. */
  f1: number | null;
}

export interface MetricsReport {
  total: number;
  perCategory: CategoryMetrics[];
  /** Averages over categories where the component metric is defined. */
  macroPrecision: number | null;
  macroRecall: number | null;
  macroF1: number | null;
  /** Fraction of items where thresholded prediction === expected (incl. benign). */
  exactMatchAccuracy: number;
  benignTotal: number;
  benignFalseFlags: number;
  benignFalseFlagRate: number | null;
  /** confusion[expected][predicted] = count, with 'NONE' standing in for null. */
  confusion: Record<string, Record<string, number>>;
}

export const NONE_LABEL = 'NONE';

/**
 * Mirrors production gating (DetectionFilterService): a prediction below the
 * confidence threshold produces no detection.
 */
export function applyThreshold(
  predicted: EvalLabel,
  confidence: number,
  threshold: number,
): EvalLabel {
  if (predicted === null) return null;
  return confidence >= threshold ? predicted : null;
}

function labelKey(label: EvalLabel): string {
  return label ?? NONE_LABEL;
}

export function computeMetrics(
  outcomes: readonly EvalOutcome[],
  threshold: number,
): MetricsReport {
  const categories = new Set<string>();
  const confusion: Record<string, Record<string, number>> = {};

  let exactMatches = 0;
  let benignTotal = 0;
  let benignFalseFlags = 0;

  const thresholded = outcomes.map((o) => {
    const predicted = applyThreshold(o.predicted, o.confidence, threshold);
    if (o.expected !== null) categories.add(o.expected);
    if (predicted !== null) categories.add(predicted);
    return { ...o, predicted };
  });

  for (const o of thresholded) {
    const expKey = labelKey(o.expected);
    const predKey = labelKey(o.predicted);
    confusion[expKey] = confusion[expKey] ?? {};
    confusion[expKey][predKey] = (confusion[expKey][predKey] ?? 0) + 1;

    if (o.expected === o.predicted) exactMatches++;
    if (o.expected === null) {
      benignTotal++;
      if (o.predicted !== null) benignFalseFlags++;
    }
  }

  const perCategory: CategoryMetrics[] = [...categories].sort().map((category) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const o of thresholded) {
      if (o.expected === category && o.predicted === category) tp++;
      else if (o.predicted === category && o.expected !== category) fp++;
      else if (o.expected === category && o.predicted !== category) fn++;
    }
    const support = tp + fn;
    const precision = tp + fp > 0 ? tp / (tp + fp) : null;
    const recall = support > 0 ? tp / support : null;
    const f1 =
      precision !== null && recall !== null
        ? precision + recall > 0
          ? (2 * precision * recall) / (precision + recall)
          : 0
        : null;
    return { category, tp, fp, fn, support, precision, recall, f1 };
  });

  const defined = (values: Array<number | null>): number | null => {
    const xs = values.filter((v): v is number => v !== null);
    return xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };

  return {
    total: outcomes.length,
    perCategory,
    macroPrecision: defined(perCategory.map((c) => c.precision)),
    macroRecall: defined(perCategory.map((c) => c.recall)),
    macroF1: defined(perCategory.map((c) => c.f1)),
    exactMatchAccuracy: outcomes.length > 0 ? exactMatches / outcomes.length : 0,
    benignTotal,
    benignFalseFlags,
    benignFalseFlagRate: benignTotal > 0 ? benignFalseFlags / benignTotal : null,
    confusion,
  };
}

export function groupByLanguage(
  outcomes: readonly EvalOutcome[],
): Map<string, EvalOutcome[]> {
  const groups = new Map<string, EvalOutcome[]>();
  for (const o of outcomes) {
    const group = groups.get(o.language);
    if (group) group.push(o);
    else groups.set(o.language, [o]);
  }
  return groups;
}
