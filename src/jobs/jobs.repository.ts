import { JobType } from '@prisma/client';
import { ClaimedJob } from './job';

// 작업 큐 저장소 경계. 워커는 이것에만 의존한다.
export abstract class JobsRepository {
  // 실행할 수 있는 작업 하나를 이 워커 소유로 잠그고 가져온다. 없으면 null.
  // 실행할 수 있는 작업: 대기 중이고 run_at이 지났거나,
  // 처리 중인데 잠근 지 staleAfterMs가 지난 것 (워커가 죽은 것으로 본다).
  // types: 이 워커가 지금 처리할 수 있는 작업 종류만 (비어 있으면 호출하지 않는다)
  abstract claimNext(
    workerId: string,
    staleAfterMs: number,
    types: JobType[],
  ): Promise<ClaimedJob | null>;

  // 성공 처리. 이 워커가 아직 잠금을 갖고 있을 때만 바뀐다. 바뀌었으면 true.
  abstract complete(id: bigint, workerId: string): Promise<boolean>;

  // 실패 처리. retryDelayMs가 있으면 DB 시계 기준 그만큼 뒤에 다시 실행하고, null이면 최종 실패로 둔다.
  // 시각이 아니라 대기 시간을 받는 이유: 실행 가능 여부를 DB 시계로 판단하므로 시각도 DB가 계산해야 한다.
  abstract fail(
    id: bigint,
    workerId: string,
    error: string,
    retryDelayMs: number | null,
  ): Promise<boolean>;
}
