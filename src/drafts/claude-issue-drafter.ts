import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { JobConfigError } from '../jobs/job-handler';
import { GameProfile } from './game-profile';
import { makeIssueDraftSchema } from './issue-draft.schema';
import {
  DraftPermanentError,
  DraftResult,
  IssueDrafter,
} from './issue-drafter';
import {
  PROMPT_VERSION,
  buildIssueDraftPrompt,
} from './prompts/issue-draft.v1';

export interface ClaudeDrafterOptions {
  apiKey?: string;
  model: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  baseURL?: string;
  timeoutMs?: number;
}

// 초안은 짧다. 넉넉하게 두되 비용이 폭주하지 않는 상한.
const MAX_TOKENS = 4000;
// 긴 응답도 끝낼 수 있게 넉넉히 두되, 회수 기준(STALE_AFTER_MS, 5분)보다는 짧아야 한다.
// 타임아웃은 재시도되므로, 너무 짧으면 끝까지 생성된(과금된) 응답을 버리고 다시 부르게 된다.
const DEFAULT_TIMEOUT_MS = 120_000;

export class ClaudeIssueDrafter extends IssueDrafter {
  private readonly client?: Anthropic;
  private readonly schema: ReturnType<typeof makeIssueDraftSchema>;

  constructor(
    private readonly options: ClaudeDrafterOptions,
    private readonly profile: GameProfile,
  ) {
    super();
    this.schema = makeIssueDraftSchema(profile);
    if (options.apiKey) {
      this.client = new Anthropic({
        apiKey: options.apiKey,
        baseURL: options.baseURL,
        // 재시도는 큐가 전담한다. (ADR 0002, 2단계 슬랙 클라이언트와 같은 이유)
        maxRetries: 0,
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      });
    }
  }

  isConfigured(): boolean {
    return this.client !== undefined;
  }

  async draft(reportText: string): Promise<DraftResult> {
    if (!this.client) throw new JobConfigError('ANTHROPIC_API_KEY is not set');
    const { system, user } = buildIssueDraftPrompt(this.profile, reportText);
    // 형식(JSON 스키마)만 보낸다. 파싱은 아래에서 직접 한다.
    const { type, schema } = betaZodOutputFormat(this.schema);

    let response;
    try {
      // parse()는 응답을 받자마자 JSON을 해석해, 거절·잘림을 확인하기 전에 실패하고
      // 그 오류 메시지에 모델 출력 일부가 들어간다. 그래서 create()로 받아 순서대로 검사한다.
      response = await this.client.beta.messages.create({
        model: this.options.model,
        max_tokens: MAX_TOKENS,
        // 안전 필터가 잘못 거절하면 서버가 다른 모델로 다시 시도한다.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content: user }],
        output_config: {
          effort: this.options.effort,
          format: { type, schema },
        },
      });
    } catch (error) {
      throw classify(error);
    }

    // 영구 실패 메시지는 DB와 로그에 남으므로 모델 출력을 넣지 않는다.
    if (response.stop_reason === 'refusal') {
      throw new DraftPermanentError('refused by safety filter');
    }
    if (response.stop_reason === 'max_tokens') {
      throw new DraftPermanentError('output truncated at max_tokens');
    }
    const text = response.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DraftPermanentError('output is not valid JSON');
    }
    const parsed = this.schema.safeParse(json);
    if (!parsed.success) {
      throw new DraftPermanentError('output did not match the schema');
    }
    return {
      content: parsed.data,
      model: response.model,
      promptVersion: PROMPT_VERSION,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  }
}

// SDK 예외를 큐가 이해하는 세 종류로 나눈다.
// - 설정 문제(JobConfigError): 고치면 다시 처리돼야 하므로 작업을 남기고 이 종류를 멈춘다.
// - 일시적(원래 예외): 큐가 백오프로 재시도한다.
// - 영구(DraftPermanentError): 다시 해도 같다. 실패로 저장하고 스레드에 안내한다.
function classify(error: unknown): unknown {
  if (!(error instanceof Anthropic.APIError)) return error;
  if (
    error instanceof Anthropic.APIConnectionError ||
    error instanceof Anthropic.RateLimitError ||
    error instanceof Anthropic.InternalServerError ||
    // SDK가 재시도 대상으로 보는 상태 코드
    error instanceof Anthropic.RequestTimeoutError ||
    error instanceof Anthropic.ConflictError ||
    error instanceof Anthropic.ClientClosedRequestError
  ) {
    return error;
  }
  const message = describe(error);
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.PaymentRequiredError ||
    // 결제 오류는 상태 코드가 달라도 오류 종류로 판별한다. (메시지 문구는 바뀔 수 있어 비교하지 않음)
    error.type === 'billing_error' ||
    // 모델 이름 오타, 지원하지 않는 옵션 조합 등. 제보 길이를 제한하므로 내용 때문인 경우는 드물다.
    error instanceof Anthropic.NotFoundError ||
    error instanceof Anthropic.BadRequestError ||
    error instanceof Anthropic.UnprocessableEntityError
  ) {
    return new JobConfigError(message);
  }
  return new DraftPermanentError(message);
}

// 예: "Anthropic 401 authentication_error: invalid x-api-key"
// error.message는 상태 코드와 응답 본문 전체를 담고 있어 쓰지 않는다.
function describe(error: {
  status: number | undefined;
  type: string | null;
  apiMessage: string | null;
}): string {
  const kind = error.type ?? 'unknown_error';
  return `Anthropic ${error.status} ${kind}: ${error.apiMessage ?? ''}`.trimEnd();
}
