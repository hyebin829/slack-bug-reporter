import { Injectable, Logger } from '@nestjs/common';
import { JobType } from '@prisma/client';
import { DraftsRepository } from '../../drafts/drafts.repository';
import { DraftPermanentError, IssueDrafter } from '../../drafts/issue-drafter';
import { PROMPT_VERSION } from '../../drafts/prompts/issue-draft.v1';
import { ReportsRepository } from '../../reports/reports.repository';
import { ClaimedJob } from '../job';
import { JobHandler } from '../job-handler';

// 제보를 LLM으로 이슈 초안으로 만든다. 슬랙 전송은 POST_DRAFT가 따로 한다.
// (슬랙 전송만 실패했을 때 LLM을 다시 부르지 않도록)
@Injectable()
export class DraftIssueHandler extends JobHandler {
  readonly type = JobType.DRAFT_ISSUE;
  private readonly logger = new Logger(DraftIssueHandler.name);

  constructor(
    private readonly reports: ReportsRepository,
    private readonly drafts: DraftsRepository,
    private readonly drafter: IssueDrafter,
  ) {
    super();
  }

  isReady(): boolean {
    return this.drafter.isConfigured();
  }

  async handle(job: ClaimedJob): Promise<void> {
    // 이미 초안이 있으면(저장 후 완료 기록 전에 워커가 죽은 경우) LLM을 다시 부르지 않는다.
    // 초안과 POST_DRAFT는 한 트랜잭션으로 저장되므로 POST_DRAFT도 이미 있다.
    if (await this.drafts.findByReport(job.reportId)) return;

    const report = await this.reports.findForDraft(job.reportId);
    if (!report) throw new Error(`report ${job.reportId} not found`);

    const started = Date.now();
    try {
      const result = await this.drafter.draft(report.text);
      await this.drafts.saveWithPostJob(report.id, {
        status: 'READY',
        ...result,
      });
      // 제보 본문과 초안 내용은 로그에 남기지 않는다.
      this.logger.log(
        `report ${report.id} drafted by ${result.model} in ${Date.now() - started}ms ` +
          `(tokens in ${result.inputTokens}, out ${result.outputTokens})`,
      );
    } catch (error) {
      if (!(error instanceof DraftPermanentError)) throw error; // 일시적·설정 오류는 워커가 처리
      await this.drafts.saveWithPostJob(report.id, {
        status: 'FAILED',
        error: error.message,
        promptVersion: PROMPT_VERSION,
      });
      this.logger.warn(
        `report ${report.id} draft failed permanently: ${error.message}`,
      );
    }
  }
}
