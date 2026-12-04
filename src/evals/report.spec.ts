import { formatSummary, resultFileName } from './report';
import { Summary } from './score';

describe('resultFileName', () => {
  it('uses date, prompt version, model and effort', () => {
    expect(
      resultFileName(
        '2026-12-04',
        'v1',
        'claude-opus-5-5',
        'medium',
        () => false,
      ),
    ).toBe('2026-12-04_v1_claude-opus-5-5_medium.json');
  });

  it('adds a number instead of overwriting an earlier run', () => {
    const taken = new Set([
      '2026-12-04_v1_claude-opus-5-5_low.json',
      '2026-12-04_v1_claude-opus-5-5_low_2.json',
    ]);
    expect(
      resultFileName('2026-12-04', 'v1', 'claude-opus-5-5', 'low', (name) =>
        taken.has(name),
      ),
    ).toBe('2026-12-04_v1_claude-opus-5-5_low_3.json');
  });
});

describe('formatSummary', () => {
  it('shows each score with its range, the baseline and the cost', () => {
    const rate = { mean: 0.85, min: 0.8, max: 0.9, scored: 72 };
    const summary: Summary = {
      isBug: { mean: 0.97, min: 0.93, max: 1, scored: 90 },
      severity: rate,
      labels: rate,
      missingInfo: rate,
      missedBugs: 1,
      labelStats: {},
      missingInfoStats: {},
      baselineAlwaysBug: 0.8,
      ok: 90,
      errors: 0,
      permanent: 0,
      fallbacks: 0,
      costUsd: 1.084,
      avgMs: 4200,
    };
    const text = formatSummary(summary);
    expect(text).toContain('버그 여부 97% (회차별 93%~100%, 90건)');
    expect(text).toContain('항상 버그라고 답하면 80%');
    expect(text).toContain('$1.08');
    expect(text).toContain('4.2초');
  });
});
