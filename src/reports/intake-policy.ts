import { NewReport } from './report-intake';

// 초안(LLM 호출)을 만들지 않는 이유. 접수 답장에 안내 문구로 쓴다.
export type DraftSkipReason = 'TOO_LONG' | 'RATE_LIMITED' | 'NO_TEXT';

// 비용 보호: 긴 메시지 하나가 큰 비용을 내지 않도록. 잘라서 보내지 않는다(잘린 초안은 틀릴 수 있음).
export const MAX_REPORT_LENGTH = 2000;
// 비용 보호: 한 사람이 짧은 시간에 초안을 대량으로 만들지 않도록.
export const DRAFTS_PER_USER_PER_HOUR = 10;

// SLACK_CHANNEL_IDS="C1,C2". 비어 있으면 null(모든 채널 허용).
export function parseChannelAllowlist(
  raw: string | undefined,
): Set<string> | null {
  const ids = (raw ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return ids.length > 0 ? new Set(ids) : null;
}

export function isAllowedChannel(
  channel: string,
  allowlist: Set<string> | null,
): boolean {
  return allowlist === null || allowlist.has(channel);
}

// recentDraftCount: 같은 사용자가 최근 1시간에 초안 대상이 된 제보 수
export function draftSkipReason(
  report: NewReport,
  recentDraftCount: number,
): DraftSkipReason | null {
  if (!report.text) return 'NO_TEXT';
  if (report.text.length > MAX_REPORT_LENGTH) return 'TOO_LONG';
  if (recentDraftCount >= DRAFTS_PER_USER_PER_HOUR) return 'RATE_LIMITED';
  return null;
}
