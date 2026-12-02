import { JobType } from '@prisma/client';

// 워커가 큐에서 가져온 작업. attempts는 이번 시도를 포함한 횟수다.
export interface ClaimedJob {
  id: bigint;
  type: JobType;
  reportId: bigint;
  attempts: number;
  maxAttempts: number;
}

const BASE_DELAY_MS = 10_000;
const MAX_DELAY_MS = 10 * 60_000;

// 재시도 대기 시간. 10초, 20초, 40초... 로 늘리고 10분에서 멈춘다.
// 슬랙 장애처럼 잠깐 안 되는 경우에 같은 요청을 몰아서 보내지 않기 위해서다.
export function retryDelayMs(attempts: number): number {
  return Math.min(BASE_DELAY_MS * 2 ** (attempts - 1), MAX_DELAY_MS);
}
