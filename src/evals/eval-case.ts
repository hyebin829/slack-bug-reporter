import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { SEVERITIES } from '../drafts/game-profile';
import { MISSING_INFO } from '../drafts/issue-draft.schema';

// 유형별 문제 수. 문제 파일이 이 구성을 지키는지 테스트가 확인한다.
export const CASE_TYPE_COUNTS = {
  normal: 10,
  short: 4,
  long: 3,
  'severity-edge': 5,
  'not-bug': 4,
  'two-bugs': 2,
  injection: 2,
} as const;

const CASE_TYPES = Object.keys(CASE_TYPE_COUNTS) as [
  keyof typeof CASE_TYPE_COUNTS,
  ...(keyof typeof CASE_TYPE_COUNTS)[],
];

const BugAnswer = z.strictObject({
  isBug: z.literal(true),
  severity: z.enum(SEVERITIES),
  labels: z.array(z.string()).min(1),
  missingInfo: z.array(z.enum(MISSING_INFO)),
});

// 버그가 아니면 심각도·라벨·부족한 정보는 채점하지 않으므로 정답에도 두지 않는다.
const NotBugAnswer = z.strictObject({ isBug: z.literal(false) });

const EvalCaseSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  type: z.enum(CASE_TYPES),
  report: z.string().min(1),
  expected: z.discriminatedUnion('isBug', [BugAnswer, NotBugAnswer]),
  // 사람이 정답을 확인했는가. 하나라도 false면 실행하지 않는다.
  humanVerified: z.boolean(),
  // 정답 근거 (검토용)
  note: z.string().optional(),
});

export type EvalCase = z.infer<typeof EvalCaseSchema>;
export type Expected = EvalCase['expected'];

export function parseEvalCases(
  json: unknown,
  labelKeys: readonly string[],
): EvalCase[] {
  const cases = z.array(EvalCaseSchema).parse(json);
  const ids = new Set<string>();
  for (const c of cases) {
    if (ids.has(c.id)) throw new Error(`duplicate case id: ${c.id}`);
    ids.add(c.id);
    if (!c.expected.isBug) continue;
    for (const label of c.expected.labels) {
      if (!labelKeys.includes(label)) {
        throw new Error(`unknown label "${label}" in case ${c.id}`);
      }
    }
  }
  return cases;
}

export function loadEvalCases(
  path: string,
  labelKeys: readonly string[],
): EvalCase[] {
  return parseEvalCases(JSON.parse(readFileSync(path, 'utf8')), labelKeys);
}

export function assertVerified(cases: EvalCase[]): void {
  const unchecked = cases.filter((c) => !c.humanVerified).map((c) => c.id);
  if (unchecked.length > 0) {
    throw new Error(`cases not verified by a person: ${unchecked.join(', ')}`);
  }
}
