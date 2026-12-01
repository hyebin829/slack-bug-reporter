import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { App, LogLevel } from '@slack/bolt';
import { ReportsService } from '../reports/reports.service';

function hasToken(value: string | undefined, prefix: string): value is string {
  return value !== undefined && value.startsWith(prefix) && value !== prefix;
}

// 슬랙 Socket Mode 연결. 메시지 이벤트를 받아 ReportsService에 넘기고, 답장은 스레드에 쓴다.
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

    app.message(async ({ message, client }) => {
      try {
        const result = await this.reports.handleMessage(
          message,
          async (channel, threadTs, text) => {
            await client.chat.postMessage({
              channel,
              thread_ts: threadTs,
              text,
            });
          },
        );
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
  }

  async onApplicationShutdown(): Promise<void> {
    await this.app?.stop();
  }
}
