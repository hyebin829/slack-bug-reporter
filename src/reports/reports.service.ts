import { Injectable } from '@nestjs/common';
import { IncomingSlackMessage, toNewReport } from './report-intake';
import { ReportsRepository } from './reports.repository';

export type ReplyInThread = (
  channel: string,
  threadTs: string,
  text: string,
) => Promise<void>;

export type HandleResult = 'ignored' | 'duplicate' | 'created';

@Injectable()
export class ReportsService {
  constructor(private readonly repository: ReportsRepository) {}

  async handleMessage(
    message: IncomingSlackMessage,
    reply: ReplyInThread,
  ): Promise<HandleResult> {
    const report = toNewReport(message);
    if (!report) return 'ignored';

    const { id, created } = await this.repository.createIfAbsent(report);
    // 이미 저장된 메시지면 답장도 이미 보냈으므로 다시 보내지 않는다.
    if (!created) return 'duplicate';

    // 알려진 한계: 저장 후 답장이 실패하면 답장 없이 남는다. 2단계(작업 큐)에서 재시도로 해결한다.
    await reply(
      report.slackChannelId,
      report.slackMessageTs,
      `접수됐습니다. (제보 #${id})`,
    );
    return 'created';
  }
}
