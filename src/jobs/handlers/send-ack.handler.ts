import { Injectable } from '@nestjs/common';
import { JobType } from '@prisma/client';
import {
  DraftSkipReason,
  MAX_REPORT_LENGTH,
} from '../../reports/intake-policy';
import { ReportsRepository } from '../../reports/reports.repository';
import { SlackNotifier } from '../../slack/slack-notifier';
import { ClaimedJob } from '../job';
import { JobHandler } from '../job-handler';

const SKIP_NOTICE: Record<DraftSkipReason, string> = {
  TOO_LONG: `제보가 너무 길어 이슈 초안은 만들지 않았어요. 핵심만 ${MAX_REPORT_LENGTH}자 이내로 다시 적어 주세요.`,
  RATE_LIMITED:
    '짧은 시간에 제보가 많아 이슈 초안은 만들지 않았어요. 잠시 후 다시 제보해 주세요.',
  NO_TEXT: '어떤 문제인지 한 줄 적어 주시면 이슈 초안을 만들어 드릴게요.',
};

// API 서버는 외부 호출을 하지 않으므로, 초안을 만들지 않는 이유도 접수 답장에 함께 쓴다.
export function ackText(
  reportId: bigint,
  reason: DraftSkipReason | null,
): string {
  const receipt = `접수됐습니다. (제보 #${reportId})`;
  return reason ? `${receipt}\n${SKIP_NOTICE[reason]}` : receipt;
}

@Injectable()
export class SendAckHandler extends JobHandler {
  readonly type = JobType.SEND_ACK;

  constructor(
    private readonly reports: ReportsRepository,
    private readonly slack: SlackNotifier,
  ) {
    super();
  }

  isReady(): boolean {
    return this.slack.isConfigured();
  }

  async handle(job: ClaimedJob): Promise<void> {
    const report = await this.reports.findLocation(job.reportId);
    if (!report) throw new Error(`report ${job.reportId} not found`);
    await this.slack.replyInThread(
      report.slackChannelId,
      report.slackMessageTs,
      ackText(report.id, report.draftSkipReason),
    );
  }
}
