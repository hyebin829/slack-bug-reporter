import { JobType } from '@prisma/client';
import {
  ReportLocation,
  ReportsRepository,
} from '../reports/reports.repository';
import { SlackNotifier } from '../slack/slack-notifier';
import { ClaimedJob } from './job';
import { JobWorker } from './job-worker';
import { JobsRepository } from './jobs.repository';

// 큐에 넣어 둔 작업을 순서대로 내주고, 완료·실패 호출을 기록하는 가짜 저장소
class FakeJobsRepository extends JobsRepository {
  readonly queue: ClaimedJob[] = [];
  readonly completed: bigint[] = [];
  readonly failed: { id: bigint; error: string; retryAt: Date | null }[] = [];
  // true면 다른 워커가 잠금을 가져간 상황을 흉내 낸다. (완료·실패 기록이 거부됨)
  ownershipLost = false;

  claimNext(): Promise<ClaimedJob | null> {
    return Promise.resolve(this.queue.shift() ?? null);
  }

  complete(id: bigint): Promise<boolean> {
    if (this.ownershipLost) return Promise.resolve(false);
    this.completed.push(id);
    return Promise.resolve(true);
  }

  fail(
    id: bigint,
    _workerId: string,
    error: string,
    retryAt: Date | null,
  ): Promise<boolean> {
    if (this.ownershipLost) return Promise.resolve(false);
    this.failed.push({ id, error, retryAt });
    return Promise.resolve(true);
  }
}

class FakeReportsRepository extends ReportsRepository {
  readonly locations = new Map<bigint, ReportLocation>();

  createIfAbsent(): never {
    throw new Error('not used');
  }

  findLocation(id: bigint): Promise<ReportLocation | null> {
    return Promise.resolve(this.locations.get(id) ?? null);
  }
}

class FakeSlackNotifier extends SlackNotifier {
  readonly sent: [string, string, string][] = [];
  configured = true;
  failWith?: Error;
  // 설정하면 답장 전송이 이 Promise가 끝날 때까지 걸린다. (처리 중 종료 테스트용)
  pending?: Promise<void>;

  isConfigured(): boolean {
    return this.configured;
  }

  async replyInThread(channel: string, threadTs: string, text: string) {
    if (this.failWith) throw this.failWith;
    await this.pending;
    this.sent.push([channel, threadTs, text]);
  }
}

function ackJob(overrides: Partial<ClaimedJob> = {}): ClaimedJob {
  return {
    id: 10n,
    type: JobType.SEND_ACK,
    reportId: 3n,
    attempts: 1,
    maxAttempts: 5,
    ...overrides,
  };
}

describe('JobWorker', () => {
  let jobs: FakeJobsRepository;
  let reports: FakeReportsRepository;
  let slack: FakeSlackNotifier;
  let worker: JobWorker;

  beforeEach(() => {
    jobs = new FakeJobsRepository();
    reports = new FakeReportsRepository();
    slack = new FakeSlackNotifier();
    worker = new JobWorker(jobs, reports, slack);
    reports.locations.set(3n, {
      id: 3n,
      slackChannelId: 'C123',
      slackMessageTs: '1700000000.000100',
    });
  });

  it('returns idle when the queue is empty', async () => {
    await expect(worker.runOnce()).resolves.toBe('idle');
  });

  it('sends the ack reply in the report thread and completes the job', async () => {
    jobs.queue.push(ackJob());

    await expect(worker.runOnce()).resolves.toBe('done');

    expect(slack.sent).toEqual([
      ['C123', '1700000000.000100', '접수됐습니다. (제보 #3)'],
    ]);
    expect(jobs.completed).toEqual([10n]);
    expect(jobs.failed).toEqual([]);
  });

  it('schedules a retry with backoff when sending fails', async () => {
    slack.failWith = new Error('ratelimited');
    jobs.queue.push(ackJob({ attempts: 2 }));
    const before = Date.now();

    await expect(worker.runOnce()).resolves.toBe('retry');

    expect(jobs.completed).toEqual([]);
    const [failure] = jobs.failed;
    expect(failure.error).toBe('ratelimited');
    // 2번째 시도 실패 → 20초 뒤 재시도
    const delay = failure.retryAt!.getTime() - before;
    expect(delay).toBeGreaterThanOrEqual(20_000);
    expect(delay).toBeLessThan(21_000);
  });

  it('gives up after the last attempt fails', async () => {
    slack.failWith = new Error('channel_not_found');
    jobs.queue.push(ackJob({ attempts: 5 }));

    await expect(worker.runOnce()).resolves.toBe('failed');

    expect(jobs.failed).toEqual([
      { id: 10n, error: 'channel_not_found', retryAt: null },
    ]);
  });

  it('fails without running a job reclaimed after too many crashes', async () => {
    jobs.queue.push(ackJob({ attempts: 6 }));

    await expect(worker.runOnce()).resolves.toBe('failed');

    expect(slack.sent).toEqual([]);
    expect(jobs.failed[0].retryAt).toBeNull();
  });

  it('retries when the report row is missing', async () => {
    jobs.queue.push(ackJob({ reportId: 999n }));

    await expect(worker.runOnce()).resolves.toBe('retry');
    expect(jobs.failed[0].error).toBe('report 999 not found');
  });

  it('does not claim jobs while Slack is not configured', async () => {
    // 토큰 없이 배포돼도 작업을 소진하지 않고 남겨 둔다. 토큰을 넣고 재시작하면 처리된다.
    slack.configured = false;
    jobs.queue.push(ackJob());

    await expect(worker.runOnce()).resolves.toBe('idle');
    expect(jobs.queue).toHaveLength(1);
  });

  it('reports a lost job when another worker took over before completion', async () => {
    jobs.ownershipLost = true;
    jobs.queue.push(ackJob());

    await expect(worker.runOnce()).resolves.toBe('lost');
  });

  it('reports a lost job when another worker took over before recording a failure', async () => {
    jobs.ownershipLost = true;
    slack.failWith = new Error('ratelimited');
    jobs.queue.push(ackJob());

    await expect(worker.runOnce()).resolves.toBe('lost');
  });

  describe('loop', () => {
    it('stops promptly while waiting for new jobs', async () => {
      worker.start();
      await new Promise((resolve) => setImmediate(resolve));

      const started = Date.now();
      await worker.stop();
      // 폴링 간격(1초)을 다 기다리지 않고 바로 멈춘다.
      expect(Date.now() - started).toBeLessThan(200);
    });

    it('finishes the job in progress before stopping', async () => {
      let finish!: () => void;
      slack.pending = new Promise<void>((resolve) => (finish = resolve));
      jobs.queue.push(ackJob());

      worker.start();
      await new Promise((resolve) => setImmediate(resolve));
      let stopped = false;
      const stopping = worker.stop().then(() => (stopped = true));

      await new Promise((resolve) => setImmediate(resolve));
      expect(stopped).toBe(false);

      finish();
      await stopping;
      expect(jobs.completed).toEqual([10n]);
    });

    it('does not claim new jobs after stop is requested', async () => {
      let finish!: () => void;
      slack.pending = new Promise<void>((resolve) => (finish = resolve));
      jobs.queue.push(ackJob({ id: 10n }), ackJob({ id: 11n }));

      worker.start();
      await new Promise((resolve) => setImmediate(resolve));
      const stopping = worker.stop();
      finish();
      await stopping;

      expect(jobs.completed).toEqual([10n]);
      expect(jobs.queue.map((job) => job.id)).toEqual([11n]);
    });
  });
});
