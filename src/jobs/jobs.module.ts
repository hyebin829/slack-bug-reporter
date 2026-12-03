import { Module } from '@nestjs/common';
import { ReportsModule } from '../reports/reports.module';
import { SlackNotifier, WebApiSlackNotifier } from '../slack/slack-notifier';
import { SendAckHandler } from './handlers/send-ack.handler';
import { JOB_HANDLERS } from './job-handler';
import { JobWorker } from './job-worker';
import { JobsRepository } from './jobs.repository';
import { PrismaJobsRepository } from './prisma-jobs.repository';

@Module({
  imports: [ReportsModule],
  providers: [
    JobWorker,
    SendAckHandler,
    { provide: JobsRepository, useClass: PrismaJobsRepository },
    { provide: SlackNotifier, useClass: WebApiSlackNotifier },
    {
      provide: JOB_HANDLERS,
      inject: [SendAckHandler],
      useFactory: (ack: SendAckHandler) => [ack],
    },
  ],
})
export class JobsModule {}
