import { DraftSkipReason } from './intake-policy';
import { NewReport } from './report-intake';

export interface ReportToSave extends NewReport {
  draftSkipReason: DraftSkipReason | null;
}

export interface CreateResult {
  id: bigint;
  // false면 같은 메시지가 이미 저장되어 있었다는 뜻 (슬랙 재전송 등)
  created: boolean;
}

// 접수 답장에 필요한 정보
export interface ReportLocation {
  id: bigint;
  slackChannelId: string;
  slackMessageTs: string;
  draftSkipReason: DraftSkipReason | null;
}

// 초안 생성에 필요한 정보
export interface ReportForDraft {
  id: bigint;
  text: string;
}

// 저장소 경계. 서비스는 이 추상 클래스에만 의존하고, 테스트에서는 가짜 구현을 쓴다.
export abstract class ReportsRepository {
  // 제보를 저장하고, 같은 트랜잭션에서 SEND_ACK와 (생략 사유가 없으면) DRAFT_ISSUE를 큐에 넣는다.
  // 이미 저장된 메시지면 아무것도 만들지 않는다.
  abstract createIfAbsent(report: ReportToSave): Promise<CreateResult>;

  // 같은 사용자가 최근 windowMs 안에 낸, 초안 대상 제보 수. DB 시계 기준.
  abstract countRecentDraftable(
    slackUserId: string,
    windowMs: number,
  ): Promise<number>;

  abstract findLocation(id: bigint): Promise<ReportLocation | null>;

  abstract findForDraft(id: bigint): Promise<ReportForDraft | null>;
}
