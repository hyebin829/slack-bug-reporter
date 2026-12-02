import { PrismaJobsRepository } from '../src/jobs/prisma-jobs.repository';
import { STALE_AFTER_MS } from '../src/jobs/job-worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaReportsRepository } from '../src/reports/prisma-reports.repository';

// 실제 DB에서 큐 쿼리(FOR UPDATE SKIP LOCKED, 재시도, 잠금 회수)를 확인한다.
// 로컬 DB에 다른 작업이 있어도 이 테스트의 작업이 먼저 잡히도록 run_at을 과거로 둔다.
describe('PrismaJobsRepository (integration)', () => {
  const prisma = new PrismaService();
  const reports = new PrismaReportsRepository(prisma);
  const jobs = new PrismaJobsRepository(prisma);
  const channel = `C_TEST_JOBS_${Date.now()}`;
  const longAgo = new Date('2000-01-01T00:00:00Z');
  let seq = 0;

  // 제보를 저장하고(접수 작업이 같이 생김) 그 작업의 run_at을 과거로 옮긴다.
  async function createJob(): Promise<bigint> {
    const { id: reportId } = await reports.createIfAbsent({
      slackChannelId: channel,
      slackMessageTs: `1700000000.${String(++seq).padStart(6, '0')}`,
      slackUserId: 'U_TEST',
      text: '큐 통합 테스트 제보',
    });
    const job = await prisma.job.findFirstOrThrow({ where: { reportId } });
    await prisma.job.update({
      where: { id: job.id },
      data: { runAt: longAgo },
    });
    return job.id;
  }

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterEach(async () => {
    // 작업은 제보를 지우면 같이 지워진다. (onDelete: Cascade)
    await prisma.report.deleteMany({ where: { slackChannelId: channel } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('gives different jobs to workers claiming at the same time', async () => {
    const ids = [await createJob(), await createJob()];

    const [a, b] = await Promise.all([
      jobs.claimNext('worker-a', STALE_AFTER_MS),
      jobs.claimNext('worker-b', STALE_AFTER_MS),
    ]);

    expect(a && b).toBeTruthy();
    expect(new Set([a!.id, b!.id])).toEqual(new Set(ids));
    expect(a!.attempts).toBe(1);
  });

  it('makes a failed job claimable again at its retry time', async () => {
    const id = await createJob();
    await jobs.claimNext('worker-a', STALE_AFTER_MS);

    await expect(
      jobs.fail(id, 'worker-a', 'ratelimited', longAgo),
    ).resolves.toBe(true);
    const row = await prisma.job.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      status: 'PENDING',
      lockedBy: null,
      lastError: 'ratelimited',
    });

    const retried = await jobs.claimNext('worker-a', STALE_AFTER_MS);
    expect(retried).toMatchObject({ id, attempts: 2 });
  });

  it('reclaims a job whose worker stopped responding', async () => {
    const id = await createJob();
    await jobs.claimNext('worker-a', STALE_AFTER_MS);
    // worker-a가 처리 중에 죽어 잠금이 오래된 상황
    await prisma.job.update({ where: { id }, data: { lockedAt: longAgo } });

    const reclaimed = await jobs.claimNext('worker-b', STALE_AFTER_MS);
    expect(reclaimed).toMatchObject({ id, attempts: 2 });

    // 뒤늦게 살아난 worker-a는 결과를 덮어쓰지 못한다.
    await expect(jobs.complete(id, 'worker-a')).resolves.toBe(false);
    await expect(jobs.complete(id, 'worker-b')).resolves.toBe(true);
    await expect(
      prisma.job.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({ status: 'DONE', lockedBy: null });
  });

  it('does not reclaim a job that is still being processed', async () => {
    const id = await createJob();
    await jobs.claimNext('worker-a', STALE_AFTER_MS);

    const next = await jobs.claimNext('worker-b', STALE_AFTER_MS);
    expect(next?.id).not.toBe(id);
    // 다른 테스트 데이터나 로컬 작업을 잡았으면 돌려놓는다.
    if (next) await jobs.fail(next.id, 'worker-b', 'test release', new Date());
  });
});
