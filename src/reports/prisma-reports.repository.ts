import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NewReport } from './report-intake';
import { CreateResult, ReportsRepository } from './reports.repository';

@Injectable()
export class PrismaReportsRepository extends ReportsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async createIfAbsent(report: NewReport): Promise<CreateResult> {
    try {
      const row = await this.prisma.report.create({
        data: report,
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
}
