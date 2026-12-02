import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaReportsRepository } from '../src/reports/prisma-reports.repository';

// 실제 DB에 붙는 통합 테스트. `pnpm smoke`가 테스트 전용 스키마(test)에서 실행한다.
describe('PrismaReportsRepository (integration)', () => {
  const prisma = new PrismaService();
  const repository = new PrismaReportsRepository(prisma);
  const channel = `C_TEST_${Date.now()}`;

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.report.deleteMany({ where: { slackChannelId: channel } });
    await prisma.$disconnect();
  });

  it('stores a message once even if it arrives twice, with one ack job', async () => {
    const report = {
      slackChannelId: channel,
      slackMessageTs: '1700000000.000100',
      slackUserId: 'U_TEST',
      text: '통합 테스트 제보',
    };

    const first = await repository.createIfAbsent(report);
    const second = await repository.createIfAbsent(report);

    expect(first.created).toBe(true);
    expect(second).toEqual({ id: first.id, created: false });
    await expect(
      prisma.report.count({ where: { slackChannelId: channel } }),
    ).resolves.toBe(1);
    // 제보 저장과 같은 트랜잭션에서 접수 답장 작업이 하나만 생긴다.
    await expect(
      prisma.job.findMany({
        where: { reportId: first.id },
        select: { type: true, status: true },
      }),
    ).resolves.toEqual([{ type: 'SEND_ACK', status: 'PENDING' }]);
  });
});
