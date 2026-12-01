import { Module } from '@nestjs/common';
import { ReportsModule } from '../reports/reports.module';
import { SlackService } from './slack.service';

@Module({
  imports: [ReportsModule],
  providers: [SlackService],
})
export class SlackModule {}
