import { Injectable } from '@nestjs/common';
import { JobType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NewReport } from './report-intake';
import {
  CreateResult,
  ReportLocation,
  ReportsRepository,
} from './reports.repository';

@Injectable()
export class PrismaReportsRepository extends ReportsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async createIfAbsent(report: NewReport): Promise<CreateResult> {
    try {
      // 중첩 create는 Prisma가 한 트랜잭션으로 실행한다.
      // 제보만 저장되고 작업이 없는 상태(답장이 영영 안 가는 제보)가 생기지 않는다.
      const row = await this.prisma.report.create({
        data: { ...report, jobs: { create: { type: JobType.SEND_ACK } } },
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

  findLocation(id: bigint): Promise<ReportLocation | null> {
    return this.prisma.report.findUnique({
      where: { id },
      select: { id: true, slackChannelId: true, slackMessageTs: true },
    });
  }
}
