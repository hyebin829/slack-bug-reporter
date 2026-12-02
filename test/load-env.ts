// 통합 테스트 준비. `pnpm smoke`가 테스트 전용 스키마(test) 주소를 DATABASE_URL로 넘긴다.
import { existsSync } from 'fs';
import { resolve } from 'path';

// 이미 설정된 환경 변수가 .env보다 우선한다. (Node 20.12+ 내장 기능)
const envPath = resolve(__dirname, '../.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

// 테스트는 테이블을 비우므로 개발용 스키마(public)에서 실행되면 안 된다.
const schema = new URL(
  process.env.DATABASE_URL ?? 'postgresql://x',
).searchParams.get('schema');
if (schema !== 'test') {
  throw new Error(
    `Integration tests must run on the "test" schema (got "${schema ?? 'public'}"). Run them with \`pnpm smoke\`.`,
  );
}
