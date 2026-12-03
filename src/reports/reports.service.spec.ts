import { DRAFTS_PER_USER_PER_HOUR } from './intake-policy';
import { IncomingSlackMessage } from './report-intake';
import {
  CreateResult,
  ReportForDraft,
  ReportLocation,
  ReportToSave,
  ReportsRepository,
} from './reports.repository';
import { IntakeOptions, ReportsService } from './reports.service';

// (채널, ts) 기준으로 중복을 막는 메모리 저장소
class InMemoryReportsRepository extends ReportsRepository {
  readonly rows = new Map<string, { id: bigint; report: ReportToSave }>();
  recentCount = 0;
  private nextId = 1n;

  createIfAbsent(report: ReportToSave): Promise<CreateResult> {
    const key = `${report.slackChannelId}:${report.slackMessageTs}`;
    const existing = this.rows.get(key);
    if (existing) return Promise.resolve({ id: existing.id, created: false });

    const id = this.nextId++;
    this.rows.set(key, { id, report });
    return Promise.resolve({ id, created: true });
  }

  countRecentDraftable(): Promise<number> {
    return Promise.resolve(this.recentCount);
  }

  findLocation(): Promise<ReportLocation | null> {
    return Promise.resolve(null);
  }

  findForDraft(): Promise<ReportForDraft | null> {
    return Promise.resolve(null);
  }

  saved(): ReportToSave[] {
    return [...this.rows.values()].map((row) => row.report);
  }
}

const message: IncomingSlackMessage = {
  channel: 'C123',
  ts: '1700000000.000100',
  user: 'U123',
  text: '결제 후 화면이 멈춰요',
};

describe('ReportsService', () => {
  let repository: InMemoryReportsRepository;

  const service = (allowed: Set<string> | null = null) =>
    new ReportsService(repository, new IntakeOptions(allowed));

  beforeEach(() => {
    repository = new InMemoryReportsRepository();
  });

  it('saves a new report to be drafted', async () => {
    await expect(service().handleMessage(message)).resolves.toBe('created');
    expect(repository.saved()).toEqual([
      expect.objectContaining({
        text: '결제 후 화면이 멈춰요',
        draftSkipReason: null,
      }),
    ]);
  });

  it('does not save twice when Slack redelivers the same message', async () => {
    const svc = service();
    await svc.handleMessage(message);
    await expect(svc.handleMessage(message)).resolves.toBe('duplicate');
    expect(repository.rows.size).toBe(1);
  });

  it('ignores messages that are not reports', async () => {
    await expect(
      service().handleMessage({ ...message, bot_id: 'B1' }),
    ).resolves.toBe('ignored');
    expect(repository.rows.size).toBe(0);
  });

  it('ignores channels outside the allowlist without saving', async () => {
    await expect(
      service(new Set(['C_OTHER'])).handleMessage(message),
    ).resolves.toBe('ignored');
    expect(repository.rows.size).toBe(0);
  });

  it('saves but skips the draft when the user hit the hourly limit', async () => {
    repository.recentCount = DRAFTS_PER_USER_PER_HOUR;
    await service().handleMessage(message);
    expect(repository.saved()[0].draftSkipReason).toBe('RATE_LIMITED');
  });
});
