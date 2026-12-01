// 통합 테스트에서 .env 의 DATABASE_URL 을 읽는다. (Node 20.12+ 내장 기능)
import { existsSync } from 'fs';
import { resolve } from 'path';

const envPath = resolve(__dirname, '../.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}
