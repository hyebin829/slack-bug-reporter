import { IssueDraftContent } from './issue-draft.schema';

const MISSING_LABEL: Record<IssueDraftContent['missingInfo'][number], string> =
  {
    steps: '재현 절차',
    expected: '기대 결과',
    actual: '실제 결과',
    environment: '환경',
  };

const EMPTY = '_제보에 없음_';

// LLM 출력과 제보 내용은 신뢰하지 않는다. 슬랙의 제어 문법(<!channel>, <@U…>, <링크|글자>)이
// 동작하지 않도록 &, <, > 를 이스케이프한다. (프롬프트 인젝션 방어 3겹째)
export function escapeSlack(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function field(value: string | null): string {
  return value ? escapeSlack(value) : EMPTY;
}

export function formatDraftMessage(
  reportId: bigint,
  draft: IssueDraftContent,
): string {
  const steps =
    draft.stepsToReproduce.length > 0
      ? draft.stepsToReproduce
          .map((step, i) => `${i + 1}. ${escapeSlack(step)}`)
          .join('\n')
      : EMPTY;
  const labels =
    draft.labels.length > 0
      ? draft.labels.map((label) => `\`${escapeSlack(label)}\``).join(' ')
      : EMPTY;
  const lines = [
    `*이슈 초안 (제보 #${reportId})*`,
    `*제목* ${escapeSlack(draft.title)}`,
    `*요약* ${escapeSlack(draft.summary)}`,
    `*재현 절차*\n${steps}`,
    `*기대 결과* ${field(draft.expected)}`,
    `*실제 결과* ${field(draft.actual)}`,
    `*환경* ${field(draft.environment)}`,
    `*라벨* ${labels}`,
    `*심각도* ${draft.severity}`,
  ];
  if (draft.missingInfo.length > 0) {
    lines.push(
      `부족한 정보: ${draft.missingInfo.map((key) => MISSING_LABEL[key]).join(', ')}`,
    );
  }
  return lines.join('\n');
}

export function notBugMessage(reportId: bigint): string {
  return `버그 제보로 보이지 않아 이슈 초안을 만들지 않았어요. (제보 #${reportId})`;
}

export function draftFailedMessage(reportId: bigint): string {
  return `이슈 초안을 만들지 못했어요. (제보 #${reportId})`;
}
