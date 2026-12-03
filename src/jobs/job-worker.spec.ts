import { JobType } from '@prisma/client';
import { ClaimedJob } from './job';
import { JobConfigError, JobHandler } from './job-handler';
import { JobWorker } from './job-worker';
import { JobsRepository } from './jobs.repository';

// 큐에 넣어 둔 작업을 순서대로 내주고, 완료·실패 호출을 기록하는 가짜 저장소.
// claimNext는 요청한 종류만 내준다.
class FakeJobsRepository extends JobsRepository {
  readonly queue: ClaimedJob[] = [];
  readonly completed: bigint[] = [];
  readonly failed: {
    id: bigint;
    error: string;
    retryDelayMs: number | null;
  }[] = [];
  readonly claimedTypes: JobType[][] = [];
  // true면 다른 워커가 잠금을 가져간 상황을 흉내 낸다. (완료·실패 기록이 거부됨)
  ownershipLost = false;

  claimNext(
    _workerId: string,
    _staleAfterMs: number,
    types: JobType[],
  ): Promise<ClaimedJob | null> {
    this.claimedTypes.push(types);
    const index = this.queue.findIndex((job) => types.includes(job.type));
    if (index === -1) return Promise.resolve(null);
    return Promise.resolve(this.queue.splice(index, 1)[0]);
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
    retryDelayMs: number | null,
  ): Promise<boolean> {
    if (this.ownershipLost) return Promise.resolve(false);
    this.failed.push({ id, error, retryDelayMs });
    return Promise.resolve(true);
  }
}

class FakeHandler extends JobHandler {
  readonly handled: bigint[] = [];
  ready = true;
  failWith?: Error;
  // 설정하면 처리가 이 Promise가 끝날 때까지 걸린다. (처리 중 종료 테스트용)
  pending?: Promise<void>;

  constructor(readonly type: JobType) {
    super();
  }

  isReady(): boolean {
    return this.ready;
  }

  async handle(job: ClaimedJob): Promise<void> {
    if (this.failWith) throw this.failWith;
    await this.pending;
    this.handled.push(job.id);
  }
}

function job(overrides: Partial<ClaimedJob> = {}): ClaimedJob {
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
  let ack: FakeHandler;
  let draft: FakeHandler;
  let worker: JobWorker;

  beforeEach(() => {
    jobs = new FakeJobsRepository();
    ack = new FakeHandler(JobType.SEND_ACK);
    draft = new FakeHandler(JobType.DRAFT_ISSUE);
    worker = new JobWorker(jobs, [ack, draft]);
  });

  it('returns idle when the queue is empty', async () => {
    await expect(worker.runOnce()).resolves.toBe('idle');
  });

  it('runs the handler for the job type and completes the job', async () => {
    jobs.queue.push(job());
    await expect(worker.runOnce()).resolves.toBe('done');
    expect(ack.handled).toEqual([10n]);
    expect(jobs.completed).toEqual([10n]);
  });

  it('claims only the types whose handler is ready', async () => {
    draft.ready = false;
    jobs.queue.push(job({ type: JobType.DRAFT_ISSUE }));

    await expect(worker.runOnce()).resolves.toBe('idle');
    expect(jobs.claimedTypes).toEqual([[JobType.SEND_ACK]]);
    expect(jobs.queue).toHaveLength(1);
  });

  it('does not claim at all when no handler is ready', async () => {
    ack.ready = false;
    draft.ready = false;
    await expect(worker.runOnce()).resolves.toBe('idle');
    expect(jobs.claimedTypes).toEqual([]);
  });

  it('schedules a retry with backoff when the handler fails', async () => {
    ack.failWith = new Error('ratelimited');
    jobs.queue.push(job({ attempts: 2 }));

    await expect(worker.runOnce()).resolves.toBe('retry');
    // 2번째 시도 실패 → 20초 뒤 재시도
    expect(jobs.failed).toEqual([
      { id: 10n, error: 'ratelimited', retryDelayMs: 20_000 },
    ]);
  });

  it('gives up after the last attempt fails', async () => {
    ack.failWith = new Error('channel_not_found');
    jobs.queue.push(job({ attempts: 5 }));

    await expect(worker.runOnce()).resolves.toBe('failed');
    expect(jobs.failed).toEqual([
      { id: 10n, error: 'channel_not_found', retryDelayMs: null },
    ]);
  });

  it('fails without running a job reclaimed after too many crashes', async () => {
    jobs.queue.push(job({ attempts: 6 }));

    await expect(worker.runOnce()).resolves.toBe('failed');
    expect(ack.handled).toEqual([]);
    expect(jobs.failed[0].retryDelayMs).toBeNull();
  });

  it('pauses the job type on a config error and leaves the job to retry', async () => {
    draft.failWith = new JobConfigError('invalid x-api-key');
    jobs.queue.push(job({ type: JobType.DRAFT_ISSUE }));

    await expect(worker.runOnce()).resolves.toBe('paused');
    expect(jobs.failed).toEqual([
      { id: 10n, error: 'invalid x-api-key', retryDelayMs: 0 },
    ]);

    // 이후에는 DRAFT_ISSUE를 가져가지 않는다.
    await worker.runOnce();
    expect(jobs.claimedTypes.at(-1)).toEqual([JobType.SEND_ACK]);
  });

  it('reports a lost job when another worker took over before completion', async () => {
    jobs.ownershipLost = true;
    jobs.queue.push(job());
    await expect(worker.runOnce()).resolves.toBe('lost');
  });

  it('reports a lost job when another worker took over before recording a failure', async () => {
    jobs.ownershipLost = true;
    ack.failWith = new Error('ratelimited');
    jobs.queue.push(job());
    await expect(worker.runOnce()).resolves.toBe('lost');
  });

  describe('loop', () => {
    it('stops promptly while waiting for new jobs', async () => {
      worker.start();
      await new Promise((resolve) => setImmediate(resolve));

      const started = Date.now();
      await worker.stop();
      expect(Date.now() - started).toBeLessThan(200);
    });

    it('finishes the job in progress before stopping', async () => {
      let finish!: () => void;
      ack.pending = new Promise<void>((resolve) => (finish = resolve));
      jobs.queue.push(job());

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
      ack.pending = new Promise<void>((resolve) => (finish = resolve));
      jobs.queue.push(job({ id: 10n }), job({ id: 11n }));

      worker.start();
      await new Promise((resolve) => setImmediate(resolve));
      const stopping = worker.stop();
      finish();
      await stopping;

      expect(jobs.completed).toEqual([10n]);
      expect(jobs.queue.map((j) => j.id)).toEqual([11n]);
    });
  });
});
