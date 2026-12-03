import { JobType } from '@prisma/client';
import { MAX_REPORT_LENGTH } from '../../reports/intake-policy';
import {
  ReportLocation,
  ReportsRepository,
} from '../../reports/reports.repository';
import { SlackNotifier } from '../../slack/slack-notifier';
import { ClaimedJob } from '../job';
import { SendAckHandler, ackText } from './send-ack.handler';

class FakeReports extends ReportsRepository {
  location: ReportLocation | null = null;
  createIfAbsent(): never {
    throw new Error('not used');
  }
  countRecentDraftable(): never {
    throw new Error('not used');
  }
  findForDraft(): never {
    throw new Error('not used');
  }
  findLocation(): Promise<ReportLocation | null> {
    return Promise.resolve(this.location);
  }
}

class FakeSlack extends SlackNotifier {
  readonly sent: [string, string, string][] = [];
  configured = true;
  isConfigured() {
    return this.configured;
  }
  replyInThread(channel: string, threadTs: string, text: string) {
    this.sent.push([channel, threadTs, text]);
    return Promise.resolve();
  }
}

const job: ClaimedJob = {
  id: 1n,
  type: JobType.SEND_ACK,
  reportId: 3n,
  attempts: 1,
  maxAttempts: 5,
};

describe('ackText', () => {
  it('is a plain receipt when the draft is not skipped', () => {
    expect(ackText(3n, null)).toBe('접수됐습니다. (제보 #3)');
  });

  it.each([
    ['TOO_LONG', `${MAX_REPORT_LENGTH}자`],
    ['RATE_LIMITED', '잠시 후'],
    ['NO_TEXT', '한 줄'],
  ] as const)('explains why the draft was skipped (%s)', (reason, hint) => {
    const text = ackText(3n, reason);
    expect(text.startsWith('접수됐습니다. (제보 #3)\n')).toBe(true);
    expect(text).toContain(hint);
  });
});

describe('SendAckHandler', () => {
  let reports: FakeReports;
  let slack: FakeSlack;
  let handler: SendAckHandler;

  beforeEach(() => {
    reports = new FakeReports();
    slack = new FakeSlack();
    handler = new SendAckHandler(reports, slack);
  });

  it('handles SEND_ACK and is ready only when Slack is configured', () => {
    expect(handler.type).toBe(JobType.SEND_ACK);
    expect(handler.isReady()).toBe(true);
    slack.configured = false;
    expect(handler.isReady()).toBe(false);
  });

  it('replies in the report thread', async () => {
    reports.location = {
      id: 3n,
      slackChannelId: 'C1',
      slackMessageTs: '1.0',
      draftSkipReason: null,
    };
    await handler.handle(job);
    expect(slack.sent).toEqual([['C1', '1.0', '접수됐습니다. (제보 #3)']]);
  });

  it('fails when the report row is missing', async () => {
    await expect(handler.handle(job)).rejects.toThrow('report 3 not found');
  });
});
