import { Module } from '@nestjs/common';
import { PrismaReportsRepository } from './prisma-reports.repository';
import { ReportsRepository } from './reports.repository';
import { ReportsService } from './reports.service';

@Module({
  providers: [
    ReportsService,
    { provide: ReportsRepository, useClass: PrismaReportsRepository },
  ],
  exports: [ReportsService],
})
export class ReportsModule {}
