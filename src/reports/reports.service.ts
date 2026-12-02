import { Injectable } from '@nestjs/common';
import { IncomingSlackMessage, toNewReport } from './report-intake';
import { ReportsRepository } from './reports.repository';

export type HandleResult = 'ignored' | 'duplicate' | 'created';

// 슬랙 메시지를 받는 쪽. 저장과 작업 등록만 하고 바로 끝난다.
// 답장 같은 외부 호출은 워커가 큐에서 꺼내 처리한다. (src/jobs)
@Injectable()
export class ReportsService {
  constructor(private readonly repository: ReportsRepository) {}

  async handleMessage(message: IncomingSlackMessage): Promise<HandleResult> {
    const report = toNewReport(message);
    if (!report) return 'ignored';

    const { created } = await this.repository.createIfAbsent(report);
    // 이미 저장된 메시지면 작업도 이미 등록되어 있다.
    return created ? 'created' : 'duplicate';
  }
}
