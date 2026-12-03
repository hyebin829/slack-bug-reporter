import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { JobType } from '@prisma/client';
import { hostname } from 'node:os';
import { ClaimedJob, retryDelayMs } from './job';
import { JOB_HANDLERS, JobConfigError, JobHandler } from './job-handler';
import { JobsRepository } from './jobs.repository';

// lost: 처리하는 동안 다른 워커가 작업을 회수해 결과를 기록하지 못함
// paused: 설정 오류로 이 작업 종류를 멈춤
export type RunResult =
  'idle' | 'done' | 'retry' | 'failed' | 'lost' | 'paused';

// 큐가 비었을 때 다시 확인하기까지 기다리는 시간
const POLL_INTERVAL_MS = 1_000;
// 처리 중인 작업이 이 시간 넘게 끝나지 않으면 워커가 죽은 것으로 보고 다시 가져간다.
export const STALE_AFTER_MS = 5 * 60_000;
// 에러 메시지는 DB에 이 길이까지만 저장한다.
const MAX_ERROR_LENGTH = 500;

// 큐에서 작업을 하나씩 꺼내 종류별 핸들러로 처리하는 워커. src/worker.ts가 별도 프로세스로 띄운다.
@Injectable()
export class JobWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(JobWorker.name);
  readonly workerId = `${hostname()}:${process.pid}`;
  private readonly paused = new Set<JobType>();
  private stopping = false;
  private loop?: Promise<void>;
  private wake?: () => void;

  constructor(
    private readonly jobs: JobsRepository,
    @Inject(JOB_HANDLERS) private readonly handlers: JobHandler[],
  ) {}

  onApplicationBootstrap(): void {
    this.start();
  }

  // 종료 경로는 src/worker.ts가 stop()을 먼저 부르는 것이다.
  // 이 훅은 그 경로를 거치지 않고 앱이 닫힐 때를 위한 안전장치다.
  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  start(): void {
    if (this.loop) return;
    const notReady = this.handlers
      .filter((h) => !h.isReady())
      .map((h) => h.type);
    if (notReady.length > 0) {
      this.logger.warn(
        `Not configured, jobs will stay pending: ${notReady.join(', ')}`,
      );
    }
    this.loop = this.run();
    this.logger.log(`Worker started (${this.workerId})`);
  }

  // 새 작업은 더 가져가지 않고, 지금 처리 중인 작업까지 끝낸 뒤 돌아온다.
  async stop(): Promise<void> {
    this.stopping = true;
    this.wake?.();
    await this.loop;
  }

  // 작업 하나를 처리한다. 테스트는 이 메서드를 직접 부른다.
  async runOnce(): Promise<RunResult> {
    // 설정이 없거나 설정 오류로 멈춘 종류는 가져가지 않는다.
    // 가져가면 재시도를 금방 소진해 FAILED가 되고, 설정을 고쳐도 처리되지 않는다.
    const types = this.handlers
      .filter((h) => h.isReady() && !this.paused.has(h.type))
      .map((h) => h.type);
    if (types.length === 0) return 'idle';

    const job = await this.jobs.claimNext(this.workerId, STALE_AFTER_MS, types);
    if (!job) return 'idle';

    // 처리 중에 워커가 죽는 일이 반복된 작업. 더 시도하지 않는다.
    if (job.attempts > job.maxAttempts) {
      await this.jobs.fail(
        job.id,
        this.workerId,
        'max attempts exceeded',
        null,
      );
      this.logger.error(`job ${job.id} failed: max attempts exceeded`);
      return 'failed';
    }

    const handler = this.handlers.find((h) => h.type === job.type);
    if (!handler) throw new Error(`no handler for ${job.type}`);

    try {
      await handler.handle(job);
    } catch (error) {
      if (error instanceof JobConfigError) return this.pause(job, error);
      return this.recordFailure(job, error);
    }
    if (!(await this.jobs.complete(job.id, this.workerId))) {
      return this.lost(job);
    }
    return 'done';
  }

  private async pause(
    job: ClaimedJob,
    error: JobConfigError,
  ): Promise<RunResult> {
    this.paused.add(job.type);
    const message = error.message.slice(0, MAX_ERROR_LENGTH);
    // 작업은 바로 다시 대기로 돌린다. 설정을 고치고 워커를 재시작하면 처리된다.
    if (!(await this.jobs.fail(job.id, this.workerId, message, 0))) {
      return this.lost(job);
    }
    this.logger.error(
      `${job.type} paused due to configuration error: ${message}. Fix it and restart the worker.`,
    );
    return 'paused';
  }

  private async recordFailure(
    job: ClaimedJob,
    error: unknown,
  ): Promise<RunResult> {
    const message = (
      error instanceof Error ? error.message : String(error)
    ).slice(0, MAX_ERROR_LENGTH);
    const delayMs =
      job.attempts < job.maxAttempts ? retryDelayMs(job.attempts) : null;
    if (!(await this.jobs.fail(job.id, this.workerId, message, delayMs))) {
      return this.lost(job);
    }
    this.logger.warn(
      `job ${job.id} (${job.type}) attempt ${job.attempts}/${job.maxAttempts} failed: ${message}` +
        (delayMs !== null ? ` (retry in ${delayMs / 1000}s)` : ' (giving up)'),
    );
    return delayMs !== null ? 'retry' : 'failed';
  }

  // 처리가 STALE_AFTER_MS보다 오래 걸려 다른 워커가 작업을 회수한 경우.
  private lost(job: ClaimedJob): RunResult {
    this.logger.warn(
      `job ${job.id} was reclaimed by another worker before this one finished`,
    );
    return 'lost';
  }

  private async run(): Promise<void> {
    while (!this.stopping) {
      let result: RunResult | 'error';
      try {
        result = await this.runOnce();
      } catch (error) {
        // DB 연결 끊김 등. 잠시 뒤 다시 시도한다.
        this.logger.error(
          'worker loop error',
          error instanceof Error ? error.stack : String(error),
        );
        result = 'error';
      }
      // 처리한 작업이 있으면 바로 다음 작업을 확인한다.
      if (result === 'idle' || result === 'error') await this.sleep();
    }
  }

  private sleep(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, POLL_INTERVAL_MS);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
}
