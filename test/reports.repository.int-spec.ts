import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaReportsRepository } from '../src/reports/prisma-reports.repository';

// 실제 DB에 붙는 통합 테스트. `pnpm smoke`가 테스트 전용 스키마(test)에서 실행한다.
// 테스트마다 테이블을 비우고 시작한다. (test/load-env.ts)
describe('PrismaReportsRepository (integration)', () => {
  const prisma = new PrismaService();
  const repository = new PrismaReportsRepository(prisma);
  const channel = 'C_TEST';

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE jobs, reports RESTART IDENTITY CASCADE`;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('stores a message once even if it arrives twice, with ack and draft jobs', async () => {
    const report = {
      slackChannelId: channel,
      slackMessageTs: '1700000000.000100',
      slackUserId: 'U_TEST',
      text: '통합 테스트 제보',
      attachments: [],
      draftSkipReason: null,
    };

    const first = await repository.createIfAbsent(report);
    const second = await repository.createIfAbsent(report);

    expect(first.created).toBe(true);
    expect(second).toEqual({ id: first.id, created: false });
    await expect(
      prisma.report.count({ where: { slackChannelId: channel } }),
    ).resolves.toBe(1);
    // 제보 저장과 같은 트랜잭션에서 접수 답장 작업과 초안 작업이 하나씩 생긴다.
    await expect(
      prisma.job.findMany({
        where: { reportId: first.id },
        select: { type: true, status: true },
        orderBy: { id: 'asc' },
      }),
    ).resolves.toEqual([
      { type: 'SEND_ACK', status: 'PENDING' },
      { type: 'DRAFT_ISSUE', status: 'PENDING' },
    ]);
  });

  it('does not enqueue a draft job when the draft is skipped', async () => {
    const { id } = await repository.createIfAbsent({
      slackChannelId: channel,
      slackMessageTs: '1700000000.000200',
      slackUserId: 'U_TEST',
      text: '',
      attachments: [],
      draftSkipReason: 'NO_TEXT',
    });

    await expect(
      prisma.job.findMany({ where: { reportId: id }, select: { type: true } }),
    ).resolves.toEqual([{ type: 'SEND_ACK' }]);
    await expect(repository.findLocation(id)).resolves.toMatchObject({
      draftSkipReason: 'NO_TEXT',
    });
  });

  it('counts recent drafted reports per user with the DB clock', async () => {
    const save = (ts: string, skip: 'NO_TEXT' | null) =>
      repository.createIfAbsent({
        slackChannelId: channel,
        slackMessageTs: ts,
        slackUserId: 'U_COUNT',
        text: skip ? '' : '제보',
        attachments: [],
        draftSkipReason: skip,
      });
    await save('1700000000.000301', null);
    await save('1700000000.000302', null);
    await save('1700000000.000303', 'NO_TEXT'); // 초안 대상이 아니므로 세지 않음

    await expect(
      repository.countRecentDraftable('U_COUNT', 60 * 60_000),
    ).resolves.toBe(2);
    await expect(
      repository.countRecentDraftable('U_OTHER', 60 * 60_000),
    ).resolves.toBe(0);
  });
});
