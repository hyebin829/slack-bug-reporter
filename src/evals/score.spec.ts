import { IssueDraftContent } from '../drafts/issue-draft.schema';
import { Expected } from './eval-case';
import { CaseResult, RunRecord, scoreDraft, summarize } from './score';

const LABELS = ['physics', 'ui'];

function draft(partial: Partial<IssueDraftContent>): IssueDraftContent {
  return {
    isBug: true,
    title: '제목',
    summary: '요약',
    stepsToReproduce: [],
    expected: null,
    actual: null,
    environment: null,
    labels: [],
    severity: 'medium',
    missingInfo: [],
    ...partial,
  };
}

const bug: Expected = {
  isBug: true,
  severity: 'high',
  labels: ['physics'],
  missingInfo: ['steps', 'expected'],
};
const notBug: Expected = { isBug: false };

// 정답을 그대로 옮긴 초안
function perfect(expected: Expected): IssueDraftContent {
  return expected.isBug ? draft(expected) : draft({ isBug: false });
}

function ok(expected: Expected, content: IssueDraftContent): RunRecord {
  return {
    kind: 'ok',
    draft: content,
    score: scoreDraft(expected, content),
    model: 'claude-opus-5-5',
    fallback: false,
    inputTokens: 100,
    outputTokens: 10,
    costUsd: 0.01,
    ms: 1000,
  };
}

function caseResult(
  id: string,
  expected: Expected,
  runs: RunRecord[],
): CaseResult {
  return { id, type: 'normal', report: '제보', expected, runs };
}

describe('scoreDraft', () => {
  it('marks every field correct when the draft matches the answer', () => {
    expect(scoreDraft(bug, perfect(bug))).toEqual({
      isBug: true,
      severity: true,
      labels: true,
      missingInfo: true,
    });
  });

  it('compares labels and missing info as sets', () => {
    const score = scoreDraft(
      { ...bug, labels: ['physics', 'ui'] },
      draft({
        severity: 'high',
        labels: ['ui', 'physics'],
        missingInfo: ['expected', 'steps'],
      }),
    );
    expect(score.labels).toBe(true);
    expect(score.missingInfo).toBe(true);
  });

  it('marks a wrong severity and extra label as incorrect', () => {
    const score = scoreDraft(
      bug,
      draft({
        severity: 'medium',
        labels: ['physics', 'ui'],
        missingInfo: ['steps', 'expected'],
      }),
    );
    expect(score).toEqual({
      isBug: true,
      severity: false,
      labels: false,
      missingInfo: true,
    });
  });

  it('only scores isBug when the answer is not a bug', () => {
    expect(scoreDraft(notBug, draft({ isBug: false }))).toEqual({
      isBug: true,
      severity: null,
      labels: null,
      missingInfo: null,
    });
    expect(scoreDraft(notBug, draft({ isBug: true }))).toEqual({
      isBug: false,
      severity: null,
      labels: null,
      missingInfo: null,
    });
  });

  it('does not score the rest when the draft misses a real bug', () => {
    expect(scoreDraft(bug, draft({ isBug: false }))).toEqual({
      isBug: false,
      severity: null,
      labels: null,
      missingInfo: null,
    });
  });
});

describe('summarize', () => {
  it('gives 100% when every draft equals the answer', () => {
    const cases = [
      caseResult('a', bug, [ok(bug, perfect(bug))]),
      caseResult('b', notBug, [ok(notBug, perfect(notBug))]),
    ];
    const summary = summarize(cases, 1, LABELS);
    expect(summary.isBug.mean).toBe(1);
    expect(summary.severity.mean).toBe(1);
    expect(summary.labels.mean).toBe(1);
    expect(summary.missingInfo.mean).toBe(1);
    expect(summary.isBug.scored).toBe(2);
    expect(summary.severity.scored).toBe(1);
  });

  it('gives low scores to a constant guess', () => {
    const guess = draft({ isBug: true, severity: 'medium' });
    const cases = [
      caseResult('a', bug, [ok(bug, guess)]),
      caseResult('b', notBug, [ok(notBug, guess)]),
      caseResult('c', notBug, [ok(notBug, guess)]),
    ];
    const summary = summarize(cases, 1, LABELS);
    expect(summary.isBug.mean).toBeCloseTo(1 / 3);
    expect(summary.severity.mean).toBe(0);
    expect(summary.labels.mean).toBe(0);
    expect(summary.missingInfo.mean).toBe(0);
    expect(summary.baselineAlwaysBug).toBeCloseTo(1 / 3);
  });

  it('reports mean, min and max across runs', () => {
    const wrong = draft({ severity: 'low', labels: ['physics'] });
    const cases = [
      caseResult('a', bug, [ok(bug, perfect(bug)), ok(bug, wrong)]),
    ];
    const summary = summarize(cases, 2, LABELS);
    expect(summary.severity).toEqual({ mean: 0.5, min: 0, max: 1, scored: 2 });
  });

  it('computes precision and recall per label', () => {
    const cases = [
      // physics 맞음, ui 잘못 고름
      caseResult('a', bug, [ok(bug, draft({ labels: ['physics', 'ui'] }))]),
      // ui 놓침, physics 잘못 고름
      caseResult('b', { ...bug, labels: ['ui'] }, [
        ok(bug, draft({ labels: ['physics'] })),
      ]),
    ];
    const stats = summarize(cases, 1, LABELS).labelStats;
    expect(stats.physics).toEqual({ precision: 0.5, recall: 1, support: 1 });
    expect(stats.ui).toEqual({ precision: 0, recall: 0, support: 1 });
  });

  it('counts errors and permanent failures without scoring them', () => {
    const cases = [
      caseResult('a', bug, [
        ok(bug, perfect(bug)),
        { kind: 'error', message: 'timeout' },
        { kind: 'permanent', message: 'refused by safety filter' },
      ]),
    ];
    const summary = summarize(cases, 3, LABELS);
    expect(summary.ok).toBe(1);
    expect(summary.errors).toBe(1);
    expect(summary.permanent).toBe(1);
    expect(summary.isBug.scored).toBe(1);
    expect(summary.costUsd).toBeCloseTo(0.01);
  });

  it('counts missed bugs separately', () => {
    const cases = [caseResult('a', bug, [ok(bug, draft({ isBug: false }))])];
    expect(summarize(cases, 1, LABELS).missedBugs).toBe(1);
  });
});
