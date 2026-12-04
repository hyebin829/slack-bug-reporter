# slack-bug-reporter

[![CI](https://github.com/hyebin829/slack-bug-reporter/actions/workflows/ci.yml/badge.svg)](https://github.com/hyebin829/slack-bug-reporter/actions/workflows/ci.yml)

슬랙 채널에 올라온 버그 제보를 LLM으로 정리해 GitHub 이슈로 만드는 봇.

> 개발 중입니다. 진행 상황은 아래 로드맵을 참고하세요.

## 하는 일 (목표)

1. 슬랙 채널의 제보 메시지를 받아 저장하고 "접수됨"으로 답한다.
2. 제보를 재현 절차 · 기대 결과 · 실제 결과 형식의 이슈 초안으로 정리하고, 라벨과 심각도를 붙인다.
3. 정보가 부족하면 슬랙 스레드에서 되묻는다. 기존 이슈와 중복인지 확인한다.
4. GitHub App으로 이슈를 만들고 링크를 스레드에 남긴다.
5. 이슈에 PR이 연결되거나 이슈가 닫히면 스레드에 알린다.

## 로드맵

- [x] 0단계: 프로젝트 세팅, 하네스
- [x] 1단계: 슬랙 메시지 → DB 저장 → 답장
- [x] 2단계: 작업 큐와 워커 ([ADR 0002](docs/adr/0002-postgres-job-queue.md))
- [ ] 3단계: LLM 이슈 초안, 평가 세트
  - [x] 초안 생성과 슬랙 표시 ([ADR 0004](docs/adr/0004-llm-draft-call.md))
  - [x] 평가 세트와 코드 채점 ([ADR 0005](docs/adr/0005-eval-set.md))
  - [ ] LLM 채점관 (제목·요약이 제보에 충실한지)
  - [ ] 사진 판단
- [ ] 4단계: GitHub 이슈 생성, 상태 알림, 배포

## 구조

```
슬랙 ──메시지──▶ API 서버 (src/main.ts)
                  │  한 트랜잭션: reports 저장 + jobs 등록
                  ▼
               PostgreSQL ◀──FOR UPDATE SKIP LOCKED── 워커 (src/worker.ts)
                                                      │ 실패하면 재시도
                                                      ▼
                                                    슬랙 스레드 답장
```

## 기술 스택

NestJS · TypeScript · PostgreSQL · Prisma · Docker Compose · Slack Socket Mode

## 로컬 실행

```bash
pnpm install
cp .env.example .env
pnpm db:up          # PostgreSQL 컨테이너
pnpm db:migrate     # 스키마 반영
pnpm start:dev          # API 서버 (슬랙 메시지 수신)
pnpm start:worker:dev   # 워커 (다른 터미널에서)
curl localhost:3000/health
```

## 초안 평가

예시 게임 기준 문제 30개로 이슈 초안을 채점한다 ([ADR 0005](docs/adr/0005-eval-set.md)). 실제 Claude API를 부르므로 비용이 든다.

```bash
pnpm eval --effort medium          # 예상 호출 수와 비용만 출력
pnpm eval --effort medium --yes    # 실행. 결과는 evals/issue-draft/results/
```

## 개발 방식

AI 코딩 도구로 개발하고, 모든 변경은 `pnpm verify`(포맷 · lint · 타입 · 테스트)를 통과해야 한다.

- [AGENTS.md](AGENTS.md): AI 도구가 따르는 규칙
- [docs/adr](docs/adr): 설계 결정 기록
- [docs/ai-log](docs/ai-log): AI에게 맡긴 작업과 검증 기록
