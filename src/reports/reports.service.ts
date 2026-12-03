import { Injectable, Logger } from '@nestjs/common';
import { draftSkipReason, isAllowedChannel } from './intake-policy';
import { IncomingSlackMessage, toNewReport } from './report-intake';
import { ReportsRepository } from './reports.repository';

export type HandleResult = 'ignored' | 'duplicate' | 'created';

const RATE_WINDOW_MS = 60 * 60_000;

// 접수 설정. 환경 변수에서 만들어 주입한다. (reports.module.ts)
export class IntakeOptions {
  // null이면 모든 채널을 받는다.
  constructor(readonly allowedChannels: Set<string> | null) {}
}

// 슬랙 메시지를 받는 쪽. 접수 판단, 저장, 작업 등록만 하고 바로 끝난다.
// 답장, LLM 호출 같은 외부 호출은 워커가 큐에서 꺼내 처리한다. (src/jobs)
@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly repository: ReportsRepository,
    private readonly options: IntakeOptions,
  ) {
    if (options.allowedChannels === null) {
      this.logger.warn('SLACK_CHANNEL_IDS is not set. Accepting all channels.');
    }
  }

  async handleMessage(message: IncomingSlackMessage): Promise<HandleResult> {
    const report = toNewReport(message);
    if (!report) return 'ignored';
    if (
      !isAllowedChannel(report.slackChannelId, this.options.allowedChannels)
    ) {
      return 'ignored';
    }

    // 동시에 들어온 메시지끼리는 1~2건 넘칠 수 있다. 비용 보호 목적이라 허용한다.
    const recent = await this.repository.countRecentDraftable(
      report.slackUserId,
      RATE_WINDOW_MS,
    );
    const { created } = await this.repository.createIfAbsent({
      ...report,
      draftSkipReason: draftSkipReason(report, recent),
    });
    // 이미 저장된 메시지면 작업도 이미 등록되어 있다.
    return created ? 'created' : 'duplicate';
  }
}
