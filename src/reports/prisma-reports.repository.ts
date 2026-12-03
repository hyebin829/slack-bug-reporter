import { Injectable } from '@nestjs/common';
import { JobType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateResult,
  ReportForDraft,
  ReportLocation,
  ReportToSave,
  ReportsRepository,
} from './reports.repository';

@Injectable()
export class PrismaReportsRepository extends ReportsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async createIfAbsent(report: ReportToSave): Promise<CreateResult> {
    const jobs: Prisma.JobCreateWithoutReportInput[] = [
      { type: JobType.SEND_ACK },
    ];
    if (report.draftSkipReason === null) {
      jobs.push({ type: JobType.DRAFT_ISSUE });
    }

    try {
      // 중첩 create는 Prisma가 한 트랜잭션으로 실행한다.
      const row = await this.prisma.report.create({
        data: {
          slackChannelId: report.slackChannelId,
          slackMessageTs: report.slackMessageTs,
          slackUserId: report.slackUserId,
          text: report.text,
          attachments: report.attachments as unknown as Prisma.InputJsonValue,
          draftSkipReason: report.draftSkipReason,
          jobs: { create: jobs },
        },
        select: { id: true },
      });
      return { id: row.id, created: true };
    } catch (error) {
      // (채널, 메시지 ts) 유니크 위반 = 이미 저장된 메시지
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const row = await this.prisma.report.findUniqueOrThrow({
          where: {
            slackChannelId_slackMessageTs: {
              slackChannelId: report.slackChannelId,
              slackMessageTs: report.slackMessageTs,
            },
          },
          select: { id: true },
        });
        return { id: row.id, created: false };
      }
      throw error;
    }
  }

  async countRecentDraftable(
    slackUserId: string,
    windowMs: number,
  ): Promise<number> {
    // 시각 비교는 DB 시계로 한다. (created_at도 DB가 채움)
    const [row] = await this.prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count
      FROM reports
      WHERE slack_user_id = ${slackUserId}
        AND draft_skip_reason IS NULL
        AND created_at > now() - ${windowMs}::int * interval '1 millisecond'
    `;
    return row?.count ?? 0;
  }

  findLocation(id: bigint): Promise<ReportLocation | null> {
    return this.prisma.report.findUnique({
      where: { id },
      select: {
        id: true,
        slackChannelId: true,
        slackMessageTs: true,
        draftSkipReason: true,
      },
    });
  }

  findForDraft(id: bigint): Promise<ReportForDraft | null> {
    return this.prisma.report.findUnique({
      where: { id },
      select: { id: true, text: true },
    });
  }
}
