import { JobType } from '@prisma/client';
import { ClaimedJob } from './job';

// 작업 종류 하나를 처리하는 단위. 워커는 준비된(isReady) 종류만 큐에서 가져간다.
// 예외를 던지면 워커가 재시도 규칙(백오프, 최대 횟수)을 적용한다.
export abstract class JobHandler {
  abstract readonly type: JobType;
  // 필요한 설정(토큰, API 키)이 있어 이 종류를 처리할 수 있는가
  abstract isReady(): boolean;
  abstract handle(job: ClaimedJob): Promise<void>;
}

// 설정 문제(키가 틀림, 권한 없음). 재시도해도 소용없으므로
// 워커는 이 종류의 작업을 더 가져가지 않고, 작업은 재시도 대기로 남긴다.
export class JobConfigError extends Error {
  override name = 'JobConfigError';
}

// Nest 주입 토큰: JobHandler[]
export const JOB_HANDLERS = Symbol('JOB_HANDLERS');
