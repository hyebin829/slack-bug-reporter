import { Module } from '@nestjs/common';
import { ReportsModule } from '../reports/reports.module';
import { SlackNotifier, WebApiSlackNotifier } from '../slack/slack-notifier';
import { JobWorker } from './job-worker';
import { JobsRepository } from './jobs.repository';
import { PrismaJobsRepository } from './prisma-jobs.repository';

@Module({
  imports: [ReportsModule],
  providers: [
    JobWorker,
    { provide: JobsRepository, useClass: PrismaJobsRepository },
    { provide: SlackNotifier, useClass: WebApiSlackNotifier },
  ],
})
export class JobsModule {}
