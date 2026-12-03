import { IssueDraftContent } from './issue-draft.schema';

export interface DraftResult {
  content: IssueDraftContent;
  // 응답에 찍힌 실제 모델. fallback이 일어나면 요청한 모델과 다르다.
  model: string;
  promptVersion: string;
  inputTokens: number;
  outputTokens: number;
}

// 다시 해도 결과가 같은 실패 (거절, 잘못된 요청, 잘린 출력). 재시도하지 않는다.
export class DraftPermanentError extends Error {
  override name = 'DraftPermanentError';
}

// LLM 경계. 워커는 이것에만 의존하고, 테스트에서는 가짜 구현을 쓴다.
// 오류 규칙: JobConfigError(설정 문제) / DraftPermanentError(영구) / 그 밖의 예외(일시적, 큐가 재시도)
export abstract class IssueDrafter {
  abstract isConfigured(): boolean;
  abstract draft(reportText: string): Promise<DraftResult>;
}
