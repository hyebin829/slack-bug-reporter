import { Injectable } from '@nestjs/common';
import { DraftStatus, JobType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DraftRecord,
  DraftsRepository,
  StoredDraft,
} from './drafts.repository';

@Injectable()
export class PrismaDraftsRepository extends DraftsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findByReport(reportId: bigint): Promise<StoredDraft | null> {
    return this.prisma.issueDraft.findUnique({
      where: { reportId },
      select: { status: true, content: true, error: true },
    });
  }

  async saveWithPostJob(reportId: bigint, record: DraftRecord): Promise<void> {
    const data: Prisma.IssueDraftUncheckedCreateInput =
      record.status === 'READY'
        ? {
            reportId,
            status: DraftStatus.READY,
            content: record.content,
            model: record.model,
            promptVersion: record.promptVersion,
            inputTokens: record.inputTokens,
            outputTokens: record.outputTokens,
          }
        : {
            reportId,
            status: DraftStatus.FAILED,
            error: record.error,
            promptVersion: record.promptVersion,
          };
    try {
      await this.prisma.$transaction([
        this.prisma.issueDraft.create({ data }),
        this.prisma.job.create({
          data: { reportId, type: JobType.POST_DRAFT },
        }),
      ]);
    } catch (error) {
      // report_id 유니크 위반 = 다른 워커가 먼저 저장함. 트랜잭션이 통째로 취소되어 작업도 생기지 않는다.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return;
      }
      throw error;
    }
  }
}
