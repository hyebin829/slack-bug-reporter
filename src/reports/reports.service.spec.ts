import { IncomingSlackMessage, NewReport } from './report-intake';
import { CreateResult, ReportsRepository } from './reports.repository';
import { ReportsService } from './reports.service';

// (채널, ts) 기준으로 중복을 막는 메모리 저장소
class InMemoryReportsRepository extends ReportsRepository {
  readonly rows = new Map<string, { id: bigint; report: NewReport }>();
  private nextId = 1n;

  createIfAbsent(report: NewReport): Promise<CreateResult> {
    const key = `${report.slackChannelId}:${report.slackMessageTs}`;
    const existing = this.rows.get(key);
    if (existing) return Promise.resolve({ id: existing.id, created: false });

    const id = this.nextId++;
    this.rows.set(key, { id, report });
    return Promise.resolve({ id, created: true });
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
  let reply: jest.Mock<Promise<void>, [string, string, string]>;

  beforeEach(() => {
    repository = new InMemoryReportsRepository();
    service = new ReportsService(repository);
    reply = jest
      .fn<Promise<void>, [string, string, string]>()
      .mockResolvedValue(undefined);
  });

  it('saves a new report and replies in its thread', async () => {
    await expect(service.handleMessage(message, reply)).resolves.toBe(
      'created',
    );

    expect(repository.rows.size).toBe(1);
    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply).toHaveBeenCalledWith(
      'C123',
      '1700000000.000100',
      '접수됐습니다. (제보 #1)',
    );
  });

  it('does not save or reply twice when Slack redelivers the same message', async () => {
    await service.handleMessage(message, reply);
    await expect(service.handleMessage(message, reply)).resolves.toBe(
      'duplicate',
    );

    expect(repository.rows.size).toBe(1);
    expect(reply).toHaveBeenCalledTimes(1);
  });

  it('ignores messages that are not reports', async () => {
    await expect(
      service.handleMessage({ ...message, bot_id: 'B1' }, reply),
    ).resolves.toBe('ignored');

    expect(repository.rows.size).toBe(0);
    expect(reply).not.toHaveBeenCalled();
  });
});
