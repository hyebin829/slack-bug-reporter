import { Injectable } from '@nestjs/common';
import { JobStatus, JobType } from '@prisma/client';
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
    types: JobType[],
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
        WHERE type::text = ANY(${types}::text[])
          AND ((status = 'PENDING' AND run_at <= now())
            OR (status = 'RUNNING'
                AND locked_at < now() - ${staleAfterMs}::int * interval '1 millisecond'))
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
    retryDelayMs: number | null,
  ): Promise<boolean> {
    // 재시도 시각을 DB 시계(now())로 계산해야 해서 SQL로 쓴다.
    const count = await this.prisma.$executeRaw`
      UPDATE jobs
      SET status = CASE WHEN ${retryDelayMs}::int IS NULL
                        THEN 'FAILED'::job_status ELSE 'PENDING'::job_status END,
          run_at = CASE WHEN ${retryDelayMs}::int IS NULL
                        THEN run_at
                        ELSE now() + ${retryDelayMs}::int * interval '1 millisecond' END,
          locked_at = NULL,
          locked_by = NULL,
          last_error = ${error},
          updated_at = now()
      WHERE id = ${id} AND locked_by = ${workerId} AND status = 'RUNNING'
    `;
    return count === 1;
  }
}
