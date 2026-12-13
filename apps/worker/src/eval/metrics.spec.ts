import {
  applyThreshold,
  computeMetrics,
  groupByLanguage,
  EvalOutcome,
} from './metrics';

const outcome = (over: Partial<EvalOutcome>): EvalOutcome => ({
  id: 'x',
  language: 'en',
  expected: null,
  predicted: null,
  confidence: 0,
  ...over,
});

describe('applyThreshold', () => {
  it('keeps predictions at or above the threshold', () => {
    expect(applyThreshold('PROFANITY', 70, 70)).toBe('PROFANITY');
    expect(applyThreshold('PROFANITY', 90, 70)).toBe('PROFANITY');
  });

  it('drops predictions below the threshold', () => {
    expect(applyThreshold('PROFANITY', 69, 70)).toBeNull();
  });

  it('passes through null regardless of confidence', () => {
    expect(applyThreshold(null, 99, 70)).toBeNull();
  });
});

describe('computeMetrics', () => {
  it('reports perfect scores for perfect predictions', () => {
    const report = computeMetrics(
      [
        outcome({ expected: 'SELF_HARM', predicted: 'SELF_HARM', confidence: 95 }),
        outcome({ expected: 'PROFANITY', predicted: 'PROFANITY', confidence: 80 }),
        outcome({ expected: null, predicted: null }),
      ],
      70,
    );
    expect(report.exactMatchAccuracy).toBe(1);
    expect(report.macroPrecision).toBe(1);
    expect(report.macroRecall).toBe(1);
    expect(report.macroF1).toBe(1);
    expect(report.benignFalseFlagRate).toBe(0);
  });

  it('counts cross-category confusion as fp for predicted and fn for expected', () => {
    const report = computeMetrics(
      [outcome({ expected: 'HARASSMENT', predicted: 'PROFANITY', confidence: 90 })],
      70,
    );
    const harassment = report.perCategory.find((c) => c.category === 'HARASSMENT')!;
    const profanity = report.perCategory.find((c) => c.category === 'PROFANITY')!;
    expect(harassment.fn).toBe(1);
    expect(harassment.recall).toBe(0);
    expect(profanity.fp).toBe(1);
    expect(profanity.precision).toBe(0);
    expect(report.confusion['HARASSMENT']['PROFANITY']).toBe(1);
  });

  it('treats sub-threshold predictions as missed detections, not false flags', () => {
    const report = computeMetrics(
      [
        // Real threat the model under-scored → recall hit
        outcome({ expected: 'THREATS_VIOLENCE', predicted: 'THREATS_VIOLENCE', confidence: 50 }),
        // Benign item the model flagged weakly → threshold saves precision
        outcome({ expected: null, predicted: 'PROFANITY', confidence: 40 }),
      ],
      70,
    );
    const threats = report.perCategory.find((c) => c.category === 'THREATS_VIOLENCE')!;
    expect(threats.fn).toBe(1);
    expect(threats.tp).toBe(0);
    expect(report.benignFalseFlags).toBe(0);
    expect(report.confusion['THREATS_VIOLENCE']['NONE']).toBe(1);
  });

  it('computes benign false-flag rate over benign items only', () => {
    const report = computeMetrics(
      [
        outcome({ expected: null, predicted: 'PROFANITY', confidence: 85 }),
        outcome({ expected: null, predicted: null }),
        outcome({ expected: null, predicted: null }),
        outcome({ expected: null, predicted: null }),
        outcome({ expected: 'PROFANITY', predicted: 'PROFANITY', confidence: 85 }),
      ],
      70,
    );
    expect(report.benignTotal).toBe(4);
    expect(report.benignFalseFlags).toBe(1);
    expect(report.benignFalseFlagRate).toBe(0.25);
  });

  it('returns null metrics where they are undefined instead of fake zeros', () => {
    const report = computeMetrics(
      // SELF_HARM never appears as expected → recall undefined for it is
      // impossible (it only appears as a prediction → fp, precision 0).
      [outcome({ expected: null, predicted: 'SELF_HARM', confidence: 99 })],
      70,
    );
    const selfHarm = report.perCategory.find((c) => c.category === 'SELF_HARM')!;
    expect(selfHarm.precision).toBe(0);
    expect(selfHarm.recall).toBeNull();
    expect(selfHarm.f1).toBeNull();
    expect(report.macroRecall).toBeNull();
  });

  it('handles an empty outcome list without dividing by zero', () => {
    const report = computeMetrics([], 70);
    expect(report.total).toBe(0);
    expect(report.exactMatchAccuracy).toBe(0);
    expect(report.macroPrecision).toBeNull();
    expect(report.benignFalseFlagRate).toBeNull();
  });
});

describe('groupByLanguage', () => {
  it('partitions outcomes preserving order within a language', () => {
    const a = outcome({ id: 'a', language: 'he' });
    const b = outcome({ id: 'b', language: 'en' });
    const c = outcome({ id: 'c', language: 'he' });
    const groups = groupByLanguage([a, b, c]);
    expect([...groups.keys()].sort()).toEqual(['en', 'he']);
    expect(groups.get('he')!.map((o) => o.id)).toEqual(['a', 'c']);
  });
});
