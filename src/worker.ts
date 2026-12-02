import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JobWorker } from './jobs/job-worker';
import { WorkerModule } from './worker.module';

// API 서버(main.ts)와 따로 띄우는 워커 프로세스. 큐의 작업을 처리한다.
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const worker = app.get(JobWorker);
  const logger = new Logger('Worker');

  // 종료 순서를 직접 정한다: 워커를 먼저 멈추고(처리 중인 작업은 끝냄) 그다음 DB 연결을 닫는다.
  // Nest의 enableShutdownHooks()는 DB 연결(onModuleDestroy)을 워커 정지보다 먼저 닫는다.
  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`${signal} received, stopping`);
    try {
      await worker.stop();
      await app.close();
      process.exit(0);
    } catch (error) {
      logger.error(
        'shutdown failed',
        error instanceof Error ? error.stack : String(error),
      );
      process.exit(1);
    }
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

void bootstrap();
