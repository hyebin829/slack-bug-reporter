import { JobType } from '@prisma/client';
import { DraftsRepository, StoredDraft } from '../../drafts/drafts.repository';
import {
  ReportLocation,
  ReportsRepository,
} from '../../reports/reports.repository';
import { SlackNotifier } from '../../slack/slack-notifier';
import { ClaimedJob } from '../job';
import { PostDraftHandler } from './post-draft.handler';

class FakeReports extends ReportsRepository {
  location: ReportLocation | null = {
    id: 3n,
    slackChannelId: 'C1',
    slackMessageTs: '1.0',
    draftSkipReason: null,
  };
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

class FakeDrafts extends DraftsRepository {
  stored: StoredDraft | null = null;
  findByReport(): Promise<StoredDraft | null> {
    return Promise.resolve(this.stored);
  }
  saveWithPostJob(): never {
    throw new Error('not used');
  }
}

class FakeSlack extends SlackNotifier {
  readonly sent: string[] = [];
  isConfigured() {
    return true;
  }
  replyInThread(_c: string, _t: string, text: string) {
    this.sent.push(text);
    return Promise.resolve();
  }
}

const content = {
  isBug: true,
  title: '설정 버튼이 안 눌림',
  summary: 's',
  stepsToReproduce: [],
  expected: null,
  actual: null,
  environment: null,
  labels: ['ui'],
  severity: 'medium',
  missingInfo: [],
};

const job: ClaimedJob = {
  id: 1n,
  type: JobType.POST_DRAFT,
  reportId: 3n,
  attempts: 1,
  maxAttempts: 5,
};

describe('PostDraftHandler', () => {
  let drafts: FakeDrafts;
  let slack: FakeSlack;
  let handler: PostDraftHandler;

  beforeEach(() => {
    drafts = new FakeDrafts();
    slack = new FakeSlack();
    handler = new PostDraftHandler(new FakeReports(), drafts, slack);
  });

  it('posts the draft in the report thread', async () => {
    drafts.stored = { status: 'READY', content, error: null };
    await handler.handle(job);
    expect(slack.sent[0]).toContain('설정 버튼이 안 눌림');
  });

  it('posts a notice when the message is not a bug', async () => {
    drafts.stored = {
      status: 'READY',
      content: { ...content, isBug: false },
      error: null,
    };
    await handler.handle(job);
    expect(slack.sent[0]).toContain('버그 제보로 보이지 않아');
  });

  it('posts a notice when drafting failed', async () => {
    drafts.stored = { status: 'FAILED', content: null, error: 'refused' };
    await handler.handle(job);
    expect(slack.sent[0]).toContain('이슈 초안을 만들지 못했어요');
  });

  it('fails when the stored draft does not match the schema', async () => {
    drafts.stored = { status: 'READY', content: { title: 1 }, error: null };
    await expect(handler.handle(job)).rejects.toThrow();
  });

  it('fails when the draft row is missing', async () => {
    await expect(handler.handle(job)).rejects.toThrow(
      'draft for report 3 not found',
    );
  });
});
