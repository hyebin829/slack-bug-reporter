import { IssueDraftContent, MISSING_INFO } from '../drafts/issue-draft.schema';
import { Expected } from './eval-case';

// 채점 대상이 아니면 null (정답이나 초안이 '버그 아님'일 때 심각도·라벨·부족한 정보)
export type FieldScore = boolean | null;

export interface CaseScore {
  isBug: boolean;
  severity: FieldScore;
  labels: FieldScore;
  missingInfo: FieldScore;
}

type ScoredField = keyof CaseScore;
type ScoredDraft = Pick<
  IssueDraftContent,
  'isBug' | 'severity' | 'labels' | 'missingInfo'
>;

export interface RunOk {
  kind: 'ok';
  draft: IssueDraftContent;
  score: CaseScore;
  // 응답의 실제 모델. 요청한 모델과 다르면 fallback
  model: string;
  fallback: boolean;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  ms: number;
}

// error: 재시도 후에도 남은 일시적 오류 / permanent: 거절, 잘림, 형식 오류
export interface RunFailed {
  kind: 'error' | 'permanent';
  message: string;
}

export type RunRecord = RunOk | RunFailed;

export interface CaseResult {
  id: string;
  type: string;
  report: string;
  expected: Expected;
  runs: RunRecord[];
}

// 회차별 정답률의 평균, 최저, 최고. scored는 전체 회차의 채점 건수
export interface Rate {
  mean: number | null;
  min: number | null;
  max: number | null;
  scored: number;
}

// 정밀도: 골랐을 때 맞은 비율 / 재현율: 골라야 할 때 고른 비율 / support: 정답에 있던 횟수
export interface KeyStat {
  precision: number | null;
  recall: number | null;
  support: number;
}

export interface Summary {
  isBug: Rate;
  severity: Rate;
  labels: Rate;
  missingInfo: Rate;
  // 정답은 버그인데 초안이 '버그 아님'이라 나머지를 채점하지 않은 건수
  missedBugs: number;
  labelStats: Record<string, KeyStat>;
  missingInfoStats: Record<string, KeyStat>;
  // "항상 버그라고 답하기"의 버그 여부 정답률. 이보다 높아야 의미가 있다.
  baselineAlwaysBug: number;
  ok: number;
  errors: number;
  permanent: number;
  fallbacks: number;
  // 성공한 응답의 비용 합. 단가를 모르는 모델이 섞이면 null
  costUsd: number | null;
  avgMs: number | null;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((x) => right.has(x));
}

export function scoreDraft(expected: Expected, draft: ScoredDraft): CaseScore {
  const isBug = draft.isBug === expected.isBug;
  // 정답이 버그 아님이거나 초안이 버그를 놓쳤으면 나머지는 채점하지 않는다.
  // (버그를 놓친 실수 하나를 네 번 세지 않기 위해)
  if (!expected.isBug || !draft.isBug) {
    return { isBug, severity: null, labels: null, missingInfo: null };
  }
  return {
    isBug,
    severity: draft.severity === expected.severity,
    labels: sameSet(draft.labels, expected.labels),
    missingInfo: sameSet(draft.missingInfo, expected.missingInfo),
  };
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function okRuns(cases: CaseResult[]) {
  return cases.flatMap((c) =>
    c.runs
      .filter((run): run is RunOk => run.kind === 'ok')
      .map((run) => ({ expected: c.expected, run })),
  );
}

function rate(cases: CaseResult[], field: ScoredField, runs: number): Rate {
  const perRun: number[] = [];
  let scored = 0;
  for (let r = 0; r < runs; r++) {
    let total = 0;
    let correct = 0;
    for (const c of cases) {
      const run = c.runs[r];
      if (!run || run.kind !== 'ok') continue;
      const value = run.score[field];
      if (value === null) continue;
      total++;
      if (value) correct++;
    }
    scored += total;
    if (total > 0) perRun.push(correct / total);
  }
  if (perRun.length === 0) return { mean: null, min: null, max: null, scored };
  return {
    mean: average(perRun),
    min: Math.min(...perRun),
    max: Math.max(...perRun),
    scored,
  };
}

function keyStats(
  cases: CaseResult[],
  keys: readonly string[],
  field: 'labels' | 'missingInfo',
): Record<string, KeyStat> {
  const counts = new Map(keys.map((key) => [key, { tp: 0, fp: 0, fn: 0 }]));
  for (const { expected, run } of okRuns(cases)) {
    if (!expected.isBug || !run.draft.isBug) continue;
    const want = new Set<string>(expected[field]);
    const got = new Set<string>(run.draft[field]);
    for (const [key, count] of counts) {
      if (want.has(key) && got.has(key)) count.tp++;
      else if (got.has(key)) count.fp++;
      else if (want.has(key)) count.fn++;
    }
  }
  return Object.fromEntries(
    [...counts].map(([key, c]) => [
      key,
      {
        precision: ratio(c.tp, c.tp + c.fp),
        recall: ratio(c.tp, c.tp + c.fn),
        support: c.tp + c.fn,
      },
    ]),
  );
}

export function summarize(
  cases: CaseResult[],
  runs: number,
  labelKeys: readonly string[],
): Summary {
  const all = cases.flatMap((c) => c.runs);
  const ok = okRuns(cases);
  const costs = ok.map(({ run }) => run.costUsd);
  return {
    isBug: rate(cases, 'isBug', runs),
    severity: rate(cases, 'severity', runs),
    labels: rate(cases, 'labels', runs),
    missingInfo: rate(cases, 'missingInfo', runs),
    missedBugs: ok.filter(
      ({ expected, run }) => expected.isBug && !run.draft.isBug,
    ).length,
    labelStats: keyStats(cases, labelKeys, 'labels'),
    missingInfoStats: keyStats(cases, MISSING_INFO, 'missingInfo'),
    baselineAlwaysBug:
      ratio(cases.filter((c) => c.expected.isBug).length, cases.length) ?? 0,
    ok: ok.length,
    errors: all.filter((run) => run.kind === 'error').length,
    permanent: all.filter((run) => run.kind === 'permanent').length,
    fallbacks: ok.filter(({ run }) => run.fallback).length,
    costUsd: costs.some((cost) => cost === null)
      ? null
      : costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0),
    avgMs: ok.length > 0 ? average(ok.map(({ run }) => run.ms)) : null,
  };
}
