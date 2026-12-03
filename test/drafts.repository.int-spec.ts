import { PrismaDraftsRepository } from '../src/drafts/prisma-drafts.repository';
import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaReportsRepository } from '../src/reports/prisma-reports.repository';

// 초안 저장과 POST_DRAFT 등록이 한 트랜잭션인지, 제보당 하나인지 확인한다. (test 스키마)
describe('PrismaDraftsRepository (integration)', () => {
  const prisma = new PrismaService();
  const reports = new PrismaReportsRepository(prisma);
  const drafts = new PrismaDraftsRepository(prisma);

  const content = {
    isBug: true,
    title: 't',
    summary: 's',
    stepsToReproduce: [],
    expected: null,
    actual: null,
    environment: null,
    labels: [],
    severity: 'low' as const,
    missingInfo: [],
  };
  const ready = {
    status: 'READY' as const,
    content,
    model: 'claude-opus-5-5',
    promptVersion: 'v1',
    inputTokens: 10,
    outputTokens: 5,
  };

  async function createReport(): Promise<bigint> {
    const { id } = await reports.createIfAbsent({
      slackChannelId: 'C_TEST',
      slackMessageTs: '1700000000.000100',
      slackUserId: 'U_TEST',
      text: '초안 통합 테스트 제보',
      attachments: [],
      draftSkipReason: null,
    });
    return id;
  }

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE issue_drafts, jobs, reports RESTART IDENTITY CASCADE`;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('saves the draft and enqueues one post job', async () => {
    const reportId = await createReport();
    await drafts.saveWithPostJob(reportId, ready);

    await expect(drafts.findByReport(reportId)).resolves.toEqual({
      status: 'READY',
      content,
      error: null,
    });
    await expect(
      prisma.job.count({ where: { reportId, type: 'POST_DRAFT' } }),
    ).resolves.toBe(1);
  });

  it('keeps one draft and one post job when saved twice', async () => {
    const reportId = await createReport();
    await drafts.saveWithPostJob(reportId, ready);
    await drafts.saveWithPostJob(reportId, {
      status: 'FAILED',
      error: 'x',
      promptVersion: 'v1',
    });

    await expect(
      prisma.issueDraft.count({ where: { reportId } }),
    ).resolves.toBe(1);
    await expect(drafts.findByReport(reportId)).resolves.toMatchObject({
      status: 'READY',
    });
    await expect(
      prisma.job.count({ where: { reportId, type: 'POST_DRAFT' } }),
    ).resolves.toBe(1);
  });

  it('stores a failure without content', async () => {
    const reportId = await createReport();
    await drafts.saveWithPostJob(reportId, {
      status: 'FAILED',
      error: 'refused',
      promptVersion: 'v1',
    });

    await expect(drafts.findByReport(reportId)).resolves.toEqual({
      status: 'FAILED',
      content: null,
      error: 'refused',
    });
  });
});
