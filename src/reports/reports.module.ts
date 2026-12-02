import { Module } from '@nestjs/common';
import { PrismaReportsRepository } from './prisma-reports.repository';
import { ReportsRepository } from './reports.repository';
import { ReportsService } from './reports.service';

@Module({
  providers: [
    ReportsService,
    { provide: ReportsRepository, useClass: PrismaReportsRepository },
  ],
  // 워커가 답장할 위치를 찾을 때 ReportsRepository를 쓴다.
  exports: [ReportsService, ReportsRepository],
})
export class ReportsModule {}
