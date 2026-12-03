import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseChannelAllowlist } from './intake-policy';
import { PrismaReportsRepository } from './prisma-reports.repository';
import { ReportsRepository } from './reports.repository';
import { IntakeOptions, ReportsService } from './reports.service';

@Module({
  providers: [
    ReportsService,
    { provide: ReportsRepository, useClass: PrismaReportsRepository },
    {
      provide: IntakeOptions,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new IntakeOptions(
          parseChannelAllowlist(config.get<string>('SLACK_CHANNEL_IDS')),
        ),
    },
  ],
  // 워커가 제보를 찾을 때 ReportsRepository를 쓴다.
  exports: [ReportsService, ReportsRepository],
})
export class ReportsModule {}
