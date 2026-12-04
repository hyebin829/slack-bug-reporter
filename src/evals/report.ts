import { Rate, Summary } from './score';

// 같은 날 같은 설정으로 다시 돌려도 이전 결과를 덮어쓰지 않는다.
export function resultFileName(
  date: string,
  promptVersion: string,
  model: string,
  effort: string,
  exists: (name: string) => boolean,
): string {
  const base = `${date}_${promptVersion}_${model}_${effort}`;
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${base}.json` : `${base}_${n}.json`;
    if (!exists(name)) return name;
  }
}

function percent(value: number | null): string {
  return value === null ? '-' : `${Math.round(value * 100)}%`;
}

function line(label: string, rate: Rate): string {
  return `${label} ${percent(rate.mean)} (회차별 ${percent(rate.min)}~${percent(rate.max)}, ${rate.scored}건)`;
}

export function formatSummary(summary: Summary): string {
  const cost =
    summary.costUsd === null ? '알 수 없음' : `$${summary.costUsd.toFixed(2)}`;
  const time =
    summary.avgMs === null ? '-' : `${(summary.avgMs / 1000).toFixed(1)}초`;
  return [
    `${line('버그 여부', summary.isBug)} · 항상 버그라고 답하면 ${percent(summary.baselineAlwaysBug)}`,
    line('심각도', summary.severity),
    line('라벨', summary.labels),
    line('부족한 정보', summary.missingInfo),
    `버그를 놓쳐 나머지를 채점하지 않은 경우 ${summary.missedBugs}건`,
    `성공 ${summary.ok} · 오류 ${summary.errors} · 거절·형식 오류 ${summary.permanent} · fallback ${summary.fallbacks}`,
    `비용 ${cost} · 평균 ${time}`,
  ].join('\n');
}
