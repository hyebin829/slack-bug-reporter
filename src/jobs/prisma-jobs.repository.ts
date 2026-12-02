import { Injectable } from '@nestjs/common';
import { JobStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ClaimedJob } from './job';
import { JobsRepository } from './jobs.repository';

@Injectable()
export class PrismaJobsRepository extends JobsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async claimNext(
    workerId: string,
    staleAfterMs: number,
  ): Promise<ClaimedJob | null> {
    // Prisma로 표현할 수 없는 쿼리라 SQL로 쓴다. (ADR 0001, 0002)
    // FOR UPDATE SKIP LOCKED: 다른 워커가 이미 잠근 행은 기다리지 않고 건너뛴다.
    // 워커가 여러 개여도 같은 작업을 두 워커가 동시에 가져가지 않는다.
    const rows = await this.prisma.$queryRaw<ClaimedJob[]>`
      UPDATE jobs
      SET status = 'RUNNING',
          locked_at = now(),
          locked_by = ${workerId},
          attempts = attempts + 1,
          updated_at = now()
      WHERE id = (
        SELECT id FROM jobs
        WHERE (status = 'PENDING' AND run_at <= now())
           OR (status = 'RUNNING'
               AND locked_at < now() - ${staleAfterMs}::int * interval '1 millisecond')
        ORDER BY run_at, id
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id,
                type::text AS "type",
                report_id AS "reportId",
                attempts,
                max_attempts AS "maxAttempts"
    `;
    return rows[0] ?? null;
  }

  async complete(id: bigint, workerId: string): Promise<boolean> {
    const { count } = await this.prisma.job.updateMany({
      // 잠금이 다른 워커로 넘어갔으면(오래 걸려 회수됨) 덮어쓰지 않는다.
      where: { id, lockedBy: workerId, status: JobStatus.RUNNING },
      data: {
        status: JobStatus.DONE,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      },
    });
    return count === 1;
  }

  async fail(
    id: bigint,
    workerId: string,
    error: string,
    retryAt: Date | null,
  ): Promise<boolean> {
    const { count } = await this.prisma.job.updateMany({
      where: { id, lockedBy: workerId, status: JobStatus.RUNNING },
      data: {
        status: retryAt ? JobStatus.PENDING : JobStatus.FAILED,
        ...(retryAt && { runAt: retryAt }),
        lockedAt: null,
        lockedBy: null,
        lastError: error,
      },
    });
    return count === 1;
  }
}
