import { Module } from '@nestjs/common';
import { DraftsModule } from '../drafts/drafts.module';
import { ReportsModule } from '../reports/reports.module';
import { SlackNotifier, WebApiSlackNotifier } from '../slack/slack-notifier';
import { DraftIssueHandler } from './handlers/draft-issue.handler';
import { PostDraftHandler } from './handlers/post-draft.handler';
import { SendAckHandler } from './handlers/send-ack.handler';
import { JOB_HANDLERS } from './job-handler';
import { JobWorker } from './job-worker';
import { JobsRepository } from './jobs.repository';
import { PrismaJobsRepository } from './prisma-jobs.repository';

@Module({
  imports: [ReportsModule, DraftsModule],
  providers: [
    JobWorker,
    SendAckHandler,
    DraftIssueHandler,
    PostDraftHandler,
    { provide: JobsRepository, useClass: PrismaJobsRepository },
    { provide: SlackNotifier, useClass: WebApiSlackNotifier },
    {
      provide: JOB_HANDLERS,
      inject: [SendAckHandler, DraftIssueHandler, PostDraftHandler],
      useFactory: (
        ...handlers: [SendAckHandler, DraftIssueHandler, PostDraftHandler]
      ) => handlers,
    },
  ],
})
export class JobsModule {}
