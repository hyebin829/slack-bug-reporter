import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { webApi } from '@slack/bolt';
import { hasToken } from './slack-tokens';

// 슬랙에 메시지를 보내는 경계. 워커는 이것에만 의존하고, 테스트에서는 가짜 구현을 쓴다.
export abstract class SlackNotifier {
  // 토큰이 설정되어 메시지를 보낼 수 있는 상태인지
  abstract isConfigured(): boolean;

  abstract replyInThread(
    channel: string,
    threadTs: string,
    text: string,
  ): Promise<void>;
}

// 요청 하나가 이 시간 안에 끝나지 않으면 실패로 본다.
// 워커가 죽었다고 판단하는 시간(STALE_AFTER_MS, 5분)보다 훨씬 짧아야 한다.
const SLACK_TIMEOUT_MS = 15_000;

export interface SlackClientOptions {
  slackApiUrl?: string;
  timeoutMs?: number;
}

// 재시도는 작업 큐가 전담한다. (ADR 0002)
// WebClient 기본값은 실패 시 약 30분에 걸쳐 10번 재시도하고 타임아웃이 없다.
// 그대로 두면 요청 하나가 수십 분 걸려, 살아 있는 워커의 작업을 다른 워커가 회수해 답장이 중복된다.
export function createSlackClient(
  token: string,
  options: SlackClientOptions = {},
): webApi.WebClient {
  return new webApi.WebClient(token, {
    slackApiUrl: options.slackApiUrl,
    retryConfig: { retries: 0 },
    timeout: options.timeoutMs ?? SLACK_TIMEOUT_MS,
    rejectRateLimitedCalls: true,
  });
}

// Slack Web API로 보내는 실제 구현. Socket Mode 연결 없이 봇 토큰만 쓴다.
@Injectable()
export class WebApiSlackNotifier extends SlackNotifier {
  private readonly client?: webApi.WebClient;

  constructor(config: ConfigService) {
    super();
    const token = config.get<string>('SLACK_BOT_TOKEN');
    if (hasToken(token, 'xoxb-')) this.client = createSlackClient(token);
  }

  isConfigured(): boolean {
    return this.client !== undefined;
  }

  async replyInThread(
    channel: string,
    threadTs: string,
    text: string,
  ): Promise<void> {
    // 워커는 isConfigured()가 false면 작업을 가져가지 않으므로 보통은 오지 않는 경로다.
    if (!this.client) throw new Error('SLACK_BOT_TOKEN is not set');
    // 링크 미리보기를 끈다. 제보·초안에 들어 있는 링크가 펼쳐지지 않게.
    await this.client.chat.postMessage({
      channel,
      thread_ts: threadTs,
      text,
      unfurl_links: false,
      unfurl_media: false,
    });
  }
}
