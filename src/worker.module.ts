import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JobsModule } from './jobs/jobs.module';
import { PrismaModule } from './prisma/prisma.module';

// 워커 프로세스용 모듈. HTTP 서버와 슬랙 Socket Mode 연결은 포함하지 않는다.
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, JobsModule],
})
export class WorkerModule {}
