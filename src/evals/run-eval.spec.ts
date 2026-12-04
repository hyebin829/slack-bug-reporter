import {
  DraftPermanentError,
  DraftResult,
  IssueDrafter,
} from '../drafts/issue-drafter';
import { JobConfigError } from '../jobs/job-handler';
import { EvalCase } from './eval-case';
import { RunEvalOptions, runEval } from './run-eval';

type Reply = DraftResult | Error;

// 호출마다 정해 둔 응답을 돌려주는 가짜 작성기
class ScriptedDrafter extends IssueDrafter {
  calls = 0;
  inFlight = 0;
  maxInFlight = 0;

  constructor(private readonly reply: (call: number) => Reply) {
    super();
  }

  isConfigured(): boolean {
    return true;
  }

  async draft(): Promise<DraftResult> {
    const call = this.calls++;
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    await new Promise((resolve) => setImmediate(resolve));
    this.inFlight--;
    const result = this.reply(call);
    if (result instanceof Error) throw result;
    return result;
  }
}

function result(model = 'claude-opus-5-5'): DraftResult {
  return {
    content: {
      isBug: true,
      title: '제목',
      summary: '요약',
      stepsToReproduce: [],
      expected: null,
      actual: null,
      environment: null,
      labels: ['physics'],
      severity: 'high',
      missingInfo: [],
    },
    model,
    promptVersion: 'v1',
    inputTokens: 1000,
    outputTokens: 100,
  };
}

const testCase: EvalCase = {
  id: 'normal-01',
  type: 'normal',
  report: '물체가 벽을 뚫어요',
  expected: {
    isBug: true,
    severity: 'high',
    labels: ['physics'],
    missingInfo: [],
  },
  humanVerified: true,
};

const delays: number[] = [];
const options: RunEvalOptions = {
  runs: 3,
  concurrency: 2,
  requestedModel: 'claude-opus-5-5',
  retryDelaysMs: [2000, 4000],
  sleep: (ms) => {
    delays.push(ms);
    return Promise.resolve();
  },
};

beforeEach(() => {
  delays.length = 0;
});

describe('runEval', () => {
  it('runs every case the requested number of times and scores each run', async () => {
    const drafter = new ScriptedDrafter(() => result());
    const [first] = await runEval(drafter, [testCase], options);
    expect(drafter.calls).toBe(3);
    expect(first.runs).toHaveLength(3);
    expect(first.runs[0]).toMatchObject({
      kind: 'ok',
      score: { isBug: true, severity: true, labels: true, missingInfo: true },
      fallback: false,
      costUsd: (1000 * 4 + 100 * 20) / 1_000_000,
    });
  });

  it('never sends more requests at once than the concurrency limit', async () => {
    const drafter = new ScriptedDrafter(() => result());
    const cases = [testCase, { ...testCase, id: 'normal-02' }];
    await runEval(drafter, cases, options);
    expect(drafter.maxInFlight).toBe(2);
  });

  it('retries a transient error and keeps the later success', async () => {
    const drafter = new ScriptedDrafter((call) =>
      call === 0 ? new Error('Connection error') : result(),
    );
    const [first] = await runEval(drafter, [testCase], { ...options, runs: 1 });
    expect(first.runs[0].kind).toBe('ok');
    expect(delays).toEqual([2000]);
  });

  it('records an error after the retries run out', async () => {
    const drafter = new ScriptedDrafter(() => new Error('Connection error'));
    const [first] = await runEval(drafter, [testCase], { ...options, runs: 1 });
    expect(first.runs[0]).toEqual({
      kind: 'error',
      message: 'Connection error',
    });
    expect(drafter.calls).toBe(3);
    expect(delays).toEqual([2000, 4000]);
  });

  it('records a permanent failure without retrying', async () => {
    const drafter = new ScriptedDrafter(
      () => new DraftPermanentError('refused by safety filter'),
    );
    const [first] = await runEval(drafter, [testCase], { ...options, runs: 1 });
    expect(first.runs[0]).toEqual({
      kind: 'permanent',
      message: 'refused by safety filter',
    });
    expect(drafter.calls).toBe(1);
  });

  it('stops the whole run on a configuration error', async () => {
    const drafter = new ScriptedDrafter(
      () => new JobConfigError('Anthropic 401 authentication_error'),
    );
    await expect(runEval(drafter, [testCase], options)).rejects.toThrow(
      JobConfigError,
    );
  });

  it('marks a fallback when the response came from another model', async () => {
    const drafter = new ScriptedDrafter(() => result('claude-other-model'));
    const [first] = await runEval(drafter, [testCase], { ...options, runs: 1 });
    expect(first.runs[0]).toMatchObject({
      kind: 'ok',
      fallback: true,
      costUsd: null,
    });
  });

  it('refuses cases a person has not checked, before calling the model', async () => {
    const drafter = new ScriptedDrafter(() => result());
    await expect(
      runEval(drafter, [{ ...testCase, humanVerified: false }], options),
    ).rejects.toThrow(/normal-01/);
    expect(drafter.calls).toBe(0);
  });
});
