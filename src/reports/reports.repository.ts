import { NewReport } from './report-intake';

export interface CreateResult {
  id: bigint;
  // false면 같은 메시지가 이미 저장되어 있었다는 뜻 (슬랙 재전송 등)
  created: boolean;
}

// 워커가 슬랙 스레드에 답장할 때 필요한 정보
export interface ReportLocation {
  id: bigint;
  slackChannelId: string;
  slackMessageTs: string;
}

// 저장소 경계. 서비스는 이 추상 클래스에만 의존하고, 테스트에서는 가짜 구현을 쓴다.
export abstract class ReportsRepository {
  // 제보를 저장하고, 같은 트랜잭션에서 접수 답장 작업(SEND_ACK)을 큐에 넣는다.
  // 이미 저장된 메시지면 아무것도 만들지 않는다.
  abstract createIfAbsent(report: NewReport): Promise<CreateResult>;

  abstract findLocation(id: bigint): Promise<ReportLocation | null>;
}
