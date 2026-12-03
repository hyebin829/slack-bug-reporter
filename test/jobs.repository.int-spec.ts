import { JobType } from '@prisma/client';
import { PrismaJobsRepository } from '../src/jobs/prisma-jobs.repository';
import { STALE_AFTER_MS } from '../src/jobs/job-worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaReportsRepository } from '../src/reports/prisma-reports.repository';

// 실제 DB에서 큐 쿼리(FOR UPDATE SKIP LOCKED, 재시도, 잠금 회수)를 확인한다.
// 테스트 전용 스키마(test)에서 실행되며, 테스트마다 테이블을 비우고 시작한다. (test/load-env.ts)
describe('PrismaJobsRepository (integration)', () => {
  const prisma = new PrismaService();
  const reports = new PrismaReportsRepository(prisma);
  const jobs = new PrismaJobsRepository(prisma);
  const longAgo = new Date('2000-01-01T00:00:00Z');
  let seq = 0;
  const ACK = [JobType.SEND_ACK];

  // 제보를 저장하고(접수 작업이 같이 생김) 그 작업의 id를 돌려준다.
  async function createJob(): Promise<bigint> {
    const { id: reportId } = await reports.createIfAbsent({
      slackChannelId: 'C_TEST',
      slackMessageTs: `1700000000.${String(++seq).padStart(6, '0')}`,
      slackUserId: 'U_TEST',
      text: '큐 통합 테스트 제보',
      attachments: [],
      draftSkipReason: 'NO_TEXT', // 작업을 SEND_ACK 하나로 만든다
    });
    const job = await prisma.job.findFirstOrThrow({ where: { reportId } });
    return job.id;
  }

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE jobs, reports RESTART IDENTITY CASCADE`;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('gives different jobs to workers claiming at the same time', async () => {
    const ids = [await createJob(), await createJob()];

    const [a, b] = await Promise.all([
      jobs.claimNext('worker-a', STALE_AFTER_MS, ACK),
      jobs.claimNext('worker-b', STALE_AFTER_MS, ACK),
    ]);

    expect(a && b).toBeTruthy();
    expect(new Set([a!.id, b!.id])).toEqual(new Set(ids));
    expect(a!.attempts).toBe(1);
  });

  // run_at을 앱 시계로 채우면, DB 시계가 조금만 느려도 방금 만든 작업이 "아직 실행 시각 전"이 된다.
  it('hands out a job immediately after it is created', async () => {
    for (let i = 0; i < 20; i++) {
      const id = await createJob();
      await expect(
        jobs.claimNext('worker-a', STALE_AFTER_MS, ACK),
      ).resolves.toMatchObject({ id });
    }
  });

  it('makes a failed job claimable again at its retry time', async () => {
    const id = await createJob();
    await jobs.claimNext('worker-a', STALE_AFTER_MS, ACK);

    // 대기 시간 0 → DB 시계로 "지금"이 재시도 시각
    await expect(jobs.fail(id, 'worker-a', 'ratelimited', 0)).resolves.toBe(
      true,
    );
    const row = await prisma.job.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      status: 'PENDING',
      lockedBy: null,
      lastError: 'ratelimited',
    });

    const retried = await jobs.claimNext('worker-a', STALE_AFTER_MS, ACK);
    expect(retried).toMatchObject({ id, attempts: 2 });
  });

  it('reclaims a job whose worker stopped responding', async () => {
    const id = await createJob();
    await jobs.claimNext('worker-a', STALE_AFTER_MS, ACK);
    // worker-a가 처리 중에 죽어 잠금이 오래된 상황
    await prisma.job.update({ where: { id }, data: { lockedAt: longAgo } });

    const reclaimed = await jobs.claimNext('worker-b', STALE_AFTER_MS, ACK);
    expect(reclaimed).toMatchObject({ id, attempts: 2 });

    // 뒤늦게 살아난 worker-a는 결과를 덮어쓰지 못한다.
    await expect(jobs.complete(id, 'worker-a')).resolves.toBe(false);
    await expect(jobs.complete(id, 'worker-b')).resolves.toBe(true);
    await expect(
      prisma.job.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({ status: 'DONE', lockedBy: null });
  });

  it('does not reclaim a job that is still being processed', async () => {
    await createJob();
    await jobs.claimNext('worker-a', STALE_AFTER_MS, ACK);

    await expect(
      jobs.claimNext('worker-b', STALE_AFTER_MS, ACK),
    ).resolves.toBeNull();
  });

  it('does not hand out a job before its retry time', async () => {
    const id = await createJob();
    await jobs.claimNext('worker-a', STALE_AFTER_MS, ACK);
    await jobs.fail(id, 'worker-a', 'ratelimited', 60_000);

    await expect(
      jobs.claimNext('worker-a', STALE_AFTER_MS, ACK),
    ).resolves.toBeNull();
  });

  it('hands out only the requested job types', async () => {
    await createJob(); // SEND_ACK

    await expect(
      jobs.claimNext('worker-a', STALE_AFTER_MS, [JobType.DRAFT_ISSUE]),
    ).resolves.toBeNull();
    await expect(
      jobs.claimNext('worker-a', STALE_AFTER_MS, ACK),
    ).resolves.toMatchObject({ type: 'SEND_ACK' });
  });

  it('rejects a failure reported by a worker that lost the lock', async () => {
    const id = await createJob();
    await jobs.claimNext('worker-a', STALE_AFTER_MS, ACK);
    await prisma.job.update({ where: { id }, data: { lockedAt: longAgo } });
    await jobs.claimNext('worker-b', STALE_AFTER_MS, ACK);

    await expect(jobs.fail(id, 'worker-a', 'late failure', null)).resolves.toBe(
      false,
    );
    await expect(
      prisma.job.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({ status: 'RUNNING', lockedBy: 'worker-b' });
  });
});
