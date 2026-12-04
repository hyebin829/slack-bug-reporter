import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ClaudeIssueDrafter } from '../drafts/claude-issue-drafter';
import { loadGameProfile } from '../drafts/game-profile';
import { PROMPT_VERSION } from '../drafts/prompts/issue-draft.v1';
import { assertVerified, loadEvalCases } from './eval-case';
import { estimateCostUsd } from './pricing';
import { formatSummary, resultFileName } from './report';
import { runEval } from './run-eval';
import { summarize } from './score';

// 평가는 공개 예시 게임 기준이다. .env의 GAME_PROFILE(실제 게임)은 읽지 않는다. (ADR 0003, 0005)
const PROFILE_PATH = 'profiles/example.json';
const CASES_PATH = 'evals/issue-draft/cases.json';
const RESULTS_DIR = 'evals/issue-draft/results';
const EFFORTS = ['low', 'medium', 'high'] as const;
type Effort = (typeof EFFORTS)[number];

function gitCommit(): string | null {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      effort: { type: 'string', default: 'medium' },
      runs: { type: 'string', default: '3' },
      model: { type: 'string', default: 'claude-opus-5-5' },
      yes: { type: 'boolean', default: false },
    },
  });
  const { effort, model } = values;
  if (!(EFFORTS as readonly string[]).includes(effort)) {
    throw new Error(`--effort must be one of ${EFFORTS.join(', ')}`);
  }
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1 || runs > 10) {
    throw new Error('--runs must be an integer from 1 to 10');
  }

  const profile = loadGameProfile(PROFILE_PATH);
  const labelKeys = Object.keys(profile.labels);
  const cases = loadEvalCases(CASES_PATH, labelKeys);
  assertVerified(cases);

  const calls = cases.length * runs;
  const estimate = estimateCostUsd(model, calls);
  console.log(
    `${cases.length}문제 × ${runs}회 = ${calls}회 호출 · ${model} · effort ${effort} · 예상 비용 ${estimate === null ? '알 수 없음' : `약 $${estimate.toFixed(2)}`}`,
  );
  if (!values.yes) {
    console.log('실제 Claude API 비용이 듭니다. 실행하려면 --yes를 붙이세요.');
    return;
  }

  try {
    process.loadEnvFile();
  } catch {
    // .env가 없으면 이미 설정된 환경 변수만 쓴다.
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set');

  const drafter = new ClaudeIssueDrafter(
    { apiKey, model, effort: effort as Effort },
    profile,
  );
  const startedAt = new Date();
  const results = await runEval(drafter, cases, {
    runs,
    concurrency: 4,
    requestedModel: model,
    retryDelaysMs: [2000, 4000],
  });
  const summary = summarize(results, runs, labelKeys);

  mkdirSync(RESULTS_DIR, { recursive: true });
  // 로컬 날짜 (sv-SE 형식이 YYYY-MM-DD)
  const date = startedAt.toLocaleDateString('sv-SE');
  const name = resultFileName(date, PROMPT_VERSION, model, effort, (file) =>
    existsSync(join(RESULTS_DIR, file)),
  );
  const path = join(RESULTS_DIR, name);
  const config = {
    startedAt: startedAt.toISOString(),
    gitCommit: gitCommit(),
    model,
    effort,
    promptVersion: PROMPT_VERSION,
    runs,
    profile: PROFILE_PATH,
  };
  writeFileSync(
    path,
    `${JSON.stringify({ config, summary, cases: results }, null, 2)}\n`,
  );
  console.log(formatSummary(summary));
  console.log(`결과 파일: ${path}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
