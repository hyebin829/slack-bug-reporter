import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { App, LogLevel } from '@slack/bolt';
import { ReportsService } from '../reports/reports.service';
import { hasToken } from './slack-tokens';

// 슬랙 Socket Mode 연결. 메시지 이벤트를 받아 ReportsService에 넘긴다.
@Injectable()
export class SlackService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SlackService.name);
  private app?: App;

  constructor(
    private readonly config: ConfigService,
    private readonly reports: ReportsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const token = this.config.get<string>('SLACK_BOT_TOKEN');
    const appToken = this.config.get<string>('SLACK_APP_TOKEN');

    // 토큰이 없으면 슬랙 연결 없이 서버만 뜬다. (CI, 토큰 없는 로컬 환경)
    if (!hasToken(token, 'xoxb-') || !hasToken(appToken, 'xapp-')) {
      this.logger.warn('Slack tokens are not set. Slack connection disabled.');
      return;
    }

    const app = new App({
      token,
      appToken,
      socketMode: true,
      logLevel: LogLevel.WARN,
    });

    // 저장과 작업 등록만 한다. 답장은 워커(src/worker.ts)가 보낸다.
    app.message(async ({ message }) => {
      try {
        const result = await this.reports.handleMessage(message);
        // 제보 본문은 로그에 남기지 않는다.
        this.logger.log(`message ${message.ts}: ${result}`);
      } catch (error) {
        this.logger.error(
          `failed to handle message ${message.ts}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    });

    await app.start();
    this.app = app;
    this.logger.log('Slack connected (Socket Mode)');
    // 워커도 ReportsModule을 쓰지만 메시지는 받지 않으므로, 경고는 여기서만 한다.
    if (this.reports.acceptsAllChannels()) {
      this.logger.warn('SLACK_CHANNEL_IDS is not set. Accepting all channels.');
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.app?.stop();
  }
}
