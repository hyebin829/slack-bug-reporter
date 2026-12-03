import { JobType } from '@prisma/client';
import {
  DraftRecord,
  DraftsRepository,
  StoredDraft,
} from '../../drafts/drafts.repository';
import {
  DraftPermanentError,
  DraftResult,
  IssueDrafter,
} from '../../drafts/issue-drafter';
import {
  ReportForDraft,
  ReportsRepository,
} from '../../reports/reports.repository';
import { ClaimedJob } from '../job';
import { JobConfigError } from '../job-handler';
import { DraftIssueHandler } from './draft-issue.handler';

class FakeReports extends ReportsRepository {
  report: ReportForDraft | null = { id: 3n, text: '버튼이 안 눌려요' };
  createIfAbsent(): never {
    throw new Error('not used');
  }
  countRecentDraftable(): never {
    throw new Error('not used');
  }
  findLocation(): never {
    throw new Error('not used');
  }
  findForDraft(): Promise<ReportForDraft | null> {
    return Promise.resolve(this.report);
  }
}

class FakeDrafts extends DraftsRepository {
  existing: StoredDraft | null = null;
  readonly saved: [bigint, DraftRecord][] = [];
  findByReport(): Promise<StoredDraft | null> {
    return Promise.resolve(this.existing);
  }
  saveWithPostJob(reportId: bigint, record: DraftRecord): Promise<void> {
    this.saved.push([reportId, record]);
    return Promise.resolve();
  }
}

class FakeDrafter extends IssueDrafter {
  calls = 0;
  configured = true;
  failWith?: Error;
  isConfigured() {
    return this.configured;
  }
  draft(): Promise<DraftResult> {
    this.calls++;
    if (this.failWith) return Promise.reject(this.failWith);
    return Promise.resolve({
      content: {
        isBug: true,
        title: 't',
        summary: 's',
        stepsToReproduce: [],
        expected: null,
        actual: null,
        environment: null,
        labels: [],
        severity: 'low',
        missingInfo: [],
      },
      model: 'claude-opus-5-5',
      promptVersion: 'v1',
      inputTokens: 10,
      outputTokens: 5,
    });
  }
}

const job: ClaimedJob = {
  id: 1n,
  type: JobType.DRAFT_ISSUE,
  reportId: 3n,
  attempts: 1,
  maxAttempts: 5,
};

describe('DraftIssueHandler', () => {
  let reports: FakeReports;
  let drafts: FakeDrafts;
  let drafter: FakeDrafter;
  let handler: DraftIssueHandler;

  beforeEach(() => {
    reports = new FakeReports();
    drafts = new FakeDrafts();
    drafter = new FakeDrafter();
    handler = new DraftIssueHandler(reports, drafts, drafter);
  });

  it('is ready only when the drafter is configured', () => {
    expect(handler.type).toBe(JobType.DRAFT_ISSUE);
    expect(handler.isReady()).toBe(true);
    drafter.configured = false;
    expect(handler.isReady()).toBe(false);
  });

  it('saves the draft together with a post job', async () => {
    await handler.handle(job);
    expect(drafts.saved).toEqual([
      [
        3n,
        expect.objectContaining({
          status: 'READY',
          model: 'claude-opus-5-5',
          inputTokens: 10,
        }),
      ],
    ]);
  });

  it('does not call the LLM again when a draft already exists', async () => {
    drafts.existing = { status: 'READY', content: {}, error: null };
    await handler.handle(job);
    expect(drafter.calls).toBe(0);
    expect(drafts.saved).toEqual([]);
  });

  it('records a permanent failure so the thread gets a notice', async () => {
    drafter.failWith = new DraftPermanentError('refused by safety filter');
    await handler.handle(job);
    expect(drafts.saved).toEqual([
      [
        3n,
        {
          status: 'FAILED',
          error: 'refused by safety filter',
          promptVersion: 'v1',
        },
      ],
    ]);
  });

  it('lets temporary and config errors reach the worker', async () => {
    drafter.failWith = new Error('overloaded');
    await expect(handler.handle(job)).rejects.toThrow('overloaded');
    drafter.failWith = new JobConfigError('bad key');
    await expect(handler.handle(job)).rejects.toBeInstanceOf(JobConfigError);
    expect(drafts.saved).toEqual([]);
  });

  it('fails when the report row is missing', async () => {
    reports.report = null;
    await expect(handler.handle(job)).rejects.toThrow('report 3 not found');
  });
});
