import { Injectable } from '@nestjs/common';
import { JobType } from '@prisma/client';
import { DraftsRepository } from '../../drafts/drafts.repository';
import { StoredIssueDraftSchema } from '../../drafts/issue-draft.schema';
import {
  draftFailedMessage,
  formatDraftMessage,
  notBugMessage,
} from '../../drafts/slack-format';
import { ReportsRepository } from '../../reports/reports.repository';
import { SlackNotifier } from '../../slack/slack-notifier';
import { ClaimedJob } from '../job';
import { JobHandler } from '../job-handler';

// 저장된 초안(또는 실패 안내)을 제보 스레드에 올린다.
@Injectable()
export class PostDraftHandler extends JobHandler {
  readonly type = JobType.POST_DRAFT;

  constructor(
    private readonly reports: ReportsRepository,
    private readonly drafts: DraftsRepository,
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
    const stored = await this.drafts.findByReport(job.reportId);
    if (!stored) throw new Error(`draft for report ${job.reportId} not found`);

    let text: string;
    if (stored.status === 'FAILED') {
      text = draftFailedMessage(report.id);
    } else {
      const draft = StoredIssueDraftSchema.parse(stored.content);
      text = draft.isBug
        ? formatDraftMessage(report.id, draft)
        : notBugMessage(report.id);
    }
    await this.slack.replyInThread(
      report.slackChannelId,
      report.slackMessageTs,
      text,
    );
  }
}
