import { IssueDraftContent } from './issue-draft.schema';

export type DraftRecord =
  | {
      status: 'READY';
      content: IssueDraftContent;
      model: string;
      promptVersion: string;
      inputTokens: number;
      outputTokens: number;
    }
  | { status: 'FAILED'; error: string; promptVersion: string };

export interface StoredDraft {
  status: 'READY' | 'FAILED';
  // DB의 JSON. 읽는 쪽에서 StoredIssueDraftSchema로 검사한다.
  content: unknown;
  error: string | null;
}

export abstract class DraftsRepository {
  abstract findByReport(reportId: bigint): Promise<StoredDraft | null>;
  // 초안 저장과 POST_DRAFT 작업 등록을 한 트랜잭션으로 한다.
  // 이미 초안이 있으면(동시에 두 워커가 처리한 경우) 아무것도 하지 않는다.
  abstract saveWithPostJob(
    reportId: bigint,
    record: DraftRecord,
  ): Promise<void>;
}
