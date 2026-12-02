import { IncomingSlackMessage, NewReport } from './report-intake';
import {
  CreateResult,
  ReportLocation,
  ReportsRepository,
} from './reports.repository';
import { ReportsService } from './reports.service';

// (채널, ts) 기준으로 중복을 막는 메모리 저장소. 새 제보마다 접수 답장 작업을 하나 기록한다.
class InMemoryReportsRepository extends ReportsRepository {
  readonly rows = new Map<string, { id: bigint; report: NewReport }>();
  readonly ackJobs: bigint[] = [];
  private nextId = 1n;

  createIfAbsent(report: NewReport): Promise<CreateResult> {
    const key = `${report.slackChannelId}:${report.slackMessageTs}`;
    const existing = this.rows.get(key);
    if (existing) return Promise.resolve({ id: existing.id, created: false });

    const id = this.nextId++;
    this.rows.set(key, { id, report });
    this.ackJobs.push(id);
    return Promise.resolve({ id, created: true });
  }

  findLocation(): Promise<ReportLocation | null> {
    return Promise.resolve(null);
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
  let service: ReportsService;

  beforeEach(() => {
    repository = new InMemoryReportsRepository();
    service = new ReportsService(repository);
  });

  it('saves a new report and enqueues one ack job', async () => {
    await expect(service.handleMessage(message)).resolves.toBe('created');

    expect(repository.rows.size).toBe(1);
    expect(repository.ackJobs).toEqual([1n]);
  });

  it('does not save or enqueue twice when Slack redelivers the same message', async () => {
    await service.handleMessage(message);
    await expect(service.handleMessage(message)).resolves.toBe('duplicate');

    expect(repository.rows.size).toBe(1);
    expect(repository.ackJobs).toHaveLength(1);
  });

  it('ignores messages that are not reports', async () => {
    await expect(
      service.handleMessage({ ...message, bot_id: 'B1' }),
    ).resolves.toBe('ignored');

    expect(repository.rows.size).toBe(0);
    expect(repository.ackJobs).toHaveLength(0);
  });
});
