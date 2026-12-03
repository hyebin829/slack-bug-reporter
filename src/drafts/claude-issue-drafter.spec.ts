import {
  createServer,
  IncomingMessage,
  Server,
  ServerResponse,
} from 'node:http';
import { AddressInfo } from 'node:net';
import { JobConfigError } from '../jobs/job-handler';
import { ClaudeIssueDrafter } from './claude-issue-drafter';
import { GameProfile } from './game-profile';
import { DraftPermanentError } from './issue-drafter';

const profile: GameProfile = {
  name: 'g',
  description: 'd',
  labels: { crash: 'c', ui: 'u' },
  severity: { critical: 'a', high: 'b', medium: 'c', low: 'd' },
};

const draft = {
  isBug: true,
  title: '설정 버튼이 안 눌림',
  summary: '설정 버튼을 눌러도 반응이 없다.',
  stepsToReproduce: [],
  expected: null,
  actual: '반응 없음',
  environment: null,
  labels: ['ui'],
  severity: 'medium',
  missingInfo: ['steps'],
};

function message(overrides: Record<string, unknown> = {}) {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [{ type: 'text', text: JSON.stringify(draft) }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 812, output_tokens: 143 },
    ...overrides,
  };
}

// 가짜 서버가 받은 요청 본문 중 테스트에서 확인하는 필드
interface SentBody {
  model: string;
  max_tokens: number;
  output_config: { effort: string; format: { type: string } };
  fallbacks: unknown;
  messages: { content: unknown }[];
}

// 로컬 가짜 Anthropic 서버. 실제 API는 부르지 않는다.
describe('ClaudeIssueDrafter', () => {
  let server: Server;
  let requests: { headers: IncomingMessage['headers']; body: SentBody }[];
  let respond: (res: ServerResponse) => void;
  let baseURL: string;

  beforeEach(async () => {
    requests = [];
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        requests.push({
          headers: req.headers,
          body: JSON.parse(raw || '{}') as SentBody,
        });
        respond(res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const json = (status: number, body: unknown) => (res: ServerResponse) =>
    res
      .writeHead(status, { 'content-type': 'application/json' })
      .end(JSON.stringify(body));

  const apiError = (status: number, type: string) =>
    json(status, {
      type: 'error',
      error: { type, message: `${type} happened` },
    });

  function drafter(timeoutMs = 2_000) {
    return new ClaudeIssueDrafter(
      {
        apiKey: 'test-key',
        model: 'claude-opus-5-5',
        effort: 'medium',
        baseURL,
        timeoutMs,
      },
      profile,
    );
  }

  it('is not configured without an api key', async () => {
    const d = new ClaudeIssueDrafter(
      { model: 'm', effort: 'medium', baseURL },
      profile,
    );
    expect(d.isConfigured()).toBe(false);
    await expect(d.draft('x')).rejects.toBeInstanceOf(JobConfigError);
  });

  it('returns the parsed draft with model and token usage', async () => {
    respond = json(200, message());

    await expect(drafter().draft('버튼이 안 눌려요')).resolves.toEqual({
      content: draft,
      model: 'claude-opus-5-5',
      promptVersion: 'v1',
      inputTokens: 812,
      outputTokens: 143,
    });
  });

  it('sends model, effort, structured output format, and server-side fallbacks', async () => {
    respond = json(200, message());
    await drafter().draft('버튼이 안 눌려요');

    const [{ headers, body }] = requests;
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.max_tokens).toBe(4000);
    expect(body.output_config.effort).toBe('medium');
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.fallbacks).toBe('default');
    expect(headers['anthropic-beta']).toContain(
      'server-side-fallback-2026-07-01',
    );
    expect(body.messages[0].content).toBe(
      '<report>\n버튼이 안 눌려요\n</report>',
    );
  });

  // 일시적: 큐가 백오프로 재시도한다. SDK가 재시도 대상으로 보는 408, 409, 499도 포함.
  it.each([
    [429, 'rate_limit_error'],
    [529, 'overloaded_error'],
    [500, 'api_error'],
    [408, 'timeout_error'],
    [409, 'conflict_error'],
    [499, 'api_error'],
  ])(
    'rethrows %i once (the queue retries, not the SDK)',
    async (status, type) => {
      respond = apiError(status, type);
      const error = await drafter()
        .draft('x')
        .catch((e: unknown) => e);
      expect(error).not.toBeInstanceOf(DraftPermanentError);
      expect(error).not.toBeInstanceOf(JobConfigError);
      expect(requests).toHaveLength(1);
    },
  );

  it('rethrows a timeout as a retryable error', async () => {
    respond = () => {}; // 응답하지 않음
    const error = await drafter(200)
      .draft('x')
      .catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(DraftPermanentError);
    expect(requests).toHaveLength(1);
  });

  // 설정 문제: 고치면 다시 처리돼야 하므로 작업을 남긴다.
  // 402 billing_error: 크레딧 부족, 지출 한도. 400 billing_error: 상태 코드가 달라도 같은 처리.
  // 404, 400, 422: 모델 이름 오타, 지원하지 않는 옵션 조합 등. 제보 길이가 제한돼 있어 내용 때문인 경우는 드물다.
  // 이것을 영구 실패로 두면 설정을 고칠 때까지 들어온 모든 제보가 되돌릴 수 없는 실패가 된다.
  it.each([
    [401, 'authentication_error'],
    [403, 'permission_error'],
    [402, 'billing_error'],
    [400, 'billing_error'],
    [404, 'not_found_error'],
    [400, 'invalid_request_error'],
    [422, 'invalid_request_error'],
  ])('treats %i %s as a configuration error', async (status, type) => {
    respond = apiError(status, type);
    await expect(drafter().draft('x')).rejects.toBeInstanceOf(JobConfigError);
  });

  it('does not repeat the status code in the error message', async () => {
    respond = apiError(401, 'authentication_error');
    await expect(drafter().draft('x')).rejects.toThrow(
      new JobConfigError(
        'Anthropic 401 authentication_error: authentication_error happened',
      ),
    );
  });

  it('treats a request too large as permanent', async () => {
    respond = apiError(413, 'request_too_large');
    await expect(drafter().draft('x')).rejects.toBeInstanceOf(
      DraftPermanentError,
    );
  });

  // 영구 실패 메시지는 DB와 로그에 남는다. 모델 출력 조각이 들어가면 안 된다.
  const refusalText = '죄송하지만 이 요청은 도와드릴 수 없습니다';

  it('treats a refusal (after fallbacks) as permanent without leaking output', async () => {
    respond = json(
      200,
      message({
        content: [{ type: 'text', text: refusalText }],
        stop_reason: 'refusal',
        stop_details: { type: 'refusal', category: null, explanation: null },
      }),
    );
    const error = await drafter()
      .draft('x')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DraftPermanentError);
    expect((error as Error).message).toBe('refused by safety filter');
  });

  it('treats an output cut off at max_tokens as permanent', async () => {
    respond = json(
      200,
      message({
        content: [{ type: 'text', text: '{"isBug": tr' }],
        stop_reason: 'max_tokens',
      }),
    );
    const error = await drafter()
      .draft('x')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DraftPermanentError);
    expect((error as Error).message).toBe('output truncated at max_tokens');
  });

  it('treats output that is not JSON as permanent without leaking it', async () => {
    respond = json(
      200,
      message({ content: [{ type: 'text', text: refusalText }] }),
    );
    const error = await drafter()
      .draft('x')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DraftPermanentError);
    expect((error as Error).message).toBe('output is not valid JSON');
  });

  it('treats JSON that does not match the schema as permanent', async () => {
    respond = json(
      200,
      message({
        content: [
          {
            type: 'text',
            text: JSON.stringify({ ...draft, labels: ['physics'] }),
          },
        ],
      }),
    );
    const error = await drafter()
      .draft('x')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DraftPermanentError);
    expect((error as Error).message).toBe('output did not match the schema');
  });

  it('records the model that actually answered (fallback)', async () => {
    respond = json(200, message({ model: 'claude-opus-4-8' }));
    await expect(drafter().draft('x')).resolves.toMatchObject({
      model: 'claude-opus-4-8',
    });
  });
});
