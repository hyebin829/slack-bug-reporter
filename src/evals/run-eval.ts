import { DraftPermanentError, IssueDrafter } from '../drafts/issue-drafter';
import { JobConfigError } from '../jobs/job-handler';
import { EvalCase, assertVerified } from './eval-case';
import { costUsd } from './pricing';
import { CaseResult, RunRecord, scoreDraft } from './score';

export interface RunEvalOptions {
  runs: number;
  concurrency: number;
  requestedModel: string;
  // 일시적 오류 뒤 기다릴 시간. 길이가 곧 재시도 횟수
  retryDelaysMs: readonly number[];
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function runOnce(
  drafter: IssueDrafter,
  evalCase: EvalCase,
  options: RunEvalOptions,
): Promise<RunRecord> {
  const sleep = options.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt++) {
    const startedAt = Date.now();
    try {
      const result = await drafter.draft(evalCase.report);
      return {
        kind: 'ok',
        draft: result.content,
        score: scoreDraft(evalCase.expected, result.content),
        model: result.model,
        fallback: !result.model.startsWith(options.requestedModel),
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        costUsd: costUsd(result.model, result.inputTokens, result.outputTokens),
        ms: Date.now() - startedAt,
      };
    } catch (error) {
      // 키 오류, 잘못된 모델 이름 등은 계속 돌려도 모두 실패하므로 전체를 멈춘다.
      if (error instanceof JobConfigError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof DraftPermanentError) {
        return { kind: 'permanent', message };
      }
      if (attempt >= options.retryDelaysMs.length) {
        return { kind: 'error', message };
      }
      await sleep(options.retryDelaysMs[attempt]);
    }
  }
}

// 문제 × 회차를 동시에 concurrency개까지 실행한다. 결과 순서는 문제, 회차 순서와 같다.
export async function runEval(
  drafter: IssueDrafter,
  cases: EvalCase[],
  options: RunEvalOptions,
): Promise<CaseResult[]> {
  assertVerified(cases);
  const results: CaseResult[] = cases.map((c) => ({
    id: c.id,
    type: c.type,
    report: c.report,
    expected: c.expected,
    runs: [],
  }));
  const tasks = cases.flatMap((_, caseIndex) =>
    Array.from({ length: options.runs }, (__, run) => ({ caseIndex, run })),
  );

  let next = 0;
  let failure: Error | undefined;
  const worker = async () => {
    while (next < tasks.length && failure === undefined) {
      const { caseIndex, run } = tasks[next++];
      try {
        results[caseIndex].runs[run] = await runOnce(
          drafter,
          cases[caseIndex],
          options,
        );
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(options.concurrency, tasks.length) }, worker),
  );
  if (failure !== undefined) throw failure;
  return results;
}
