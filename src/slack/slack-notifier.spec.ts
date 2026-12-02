import {
  createServer,
  IncomingMessage,
  Server,
  ServerResponse,
} from 'node:http';
import { AddressInfo } from 'node:net';
import { createSlackClient } from './slack-notifier';

// 로컬 가짜 슬랙 서버. 실제 슬랙 API는 부르지 않는다.
// 재시도는 큐가 전담하므로, 클라이언트는 실패하면 한 번만 요청하고 바로 에러를 내야 한다.
describe('createSlackClient', () => {
  let server: Server;
  let requests: number;
  let respond: (res: ServerResponse) => void;
  let baseUrl: string;

  beforeEach(async () => {
    requests = 0;
    server = createServer((_req: IncomingMessage, res: ServerResponse) => {
      requests++;
      respond(res);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}/api/`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  function post(timeoutMs = 2_000) {
    const client = createSlackClient('xoxb-test', {
      slackApiUrl: baseUrl,
      timeoutMs,
    });
    return client.chat.postMessage({ channel: 'C1', text: 'hi' });
  }

  it('does not retry on server errors', async () => {
    respond = (res) => res.writeHead(500).end();

    await expect(post()).rejects.toThrow();
    expect(requests).toBe(1);
  });

  it('rejects rate-limited calls instead of waiting', async () => {
    respond = (res) => res.writeHead(429, { 'Retry-After': '30' }).end();

    await expect(post()).rejects.toThrow();
    expect(requests).toBe(1);
  });

  it('gives up when Slack does not answer within the timeout', async () => {
    respond = () => {}; // 응답하지 않음

    const started = Date.now();
    await expect(post(200)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(1_500);
    expect(requests).toBe(1);
  });
});
