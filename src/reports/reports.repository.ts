import { NewReport } from './report-intake';

export interface CreateResult {
  id: bigint;
  // false면 같은 메시지가 이미 저장되어 있었다는 뜻 (슬랙 재전송 등)
  created: boolean;
}

// 저장소 경계. 서비스는 이 추상 클래스에만 의존하고, 테스트에서는 가짜 구현을 쓴다.
export abstract class ReportsRepository {
  abstract createIfAbsent(report: NewReport): Promise<CreateResult>;
}
