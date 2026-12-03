# AGENTS.md

AI 코딩 도구가 이 레포에서 작업할 때 따르는 규칙.

## 프로젝트

슬랙 채널의 버그 제보를 받아 LLM으로 정리하고 GitHub 이슈로 만드는 봇.
NestJS + PostgreSQL(Prisma). 로컬에서는 DB만 Docker Compose로 띄운다.
API 서버(`src/main.ts`)는 제보를 저장하고 작업을 큐(`jobs` 테이블)에 넣기만 한다.
슬랙 답장 같은 외부 호출은 워커(`src/worker.ts`)가 큐에서 꺼내 처리한다.

## 명령

| 목적 | 명령 |
|---|---|
| 의존성 설치 | `pnpm install` |
| DB 실행 | `pnpm db:up` |
| 마이그레이션 | `pnpm db:migrate` |
| 개발 서버 | `pnpm start:dev` |
| 워커 | `pnpm start:worker:dev` |
| 전체 검증 (DB 불필요) | `pnpm verify` |
| 실행 확인 (DB 필요, 테스트 전용 `test` 스키마 사용) | `pnpm smoke` |

## 규칙

- 작업을 끝냈다고 말하기 전에 `pnpm verify`를 실행하고 통과를 확인한다. 실패하면 고친 뒤 다시 실행한다.
- 의존성, 모듈 구성, 환경 변수, DB 스키마를 바꿨으면 `pnpm smoke`도 실행한다. 테스트가 통과해도 실제 서버가 뜨지 않을 수 있다.
- 테스트를 통과시키려고 테스트를 지우거나 약하게 바꾸지 않는다.
- DB 통합 테스트(`test/*.int-spec.ts`)는 `test` 스키마에서만 돌고, 테스트마다 테이블을 비운다. 개발용 `public` 스키마로 실행하지 않는다.
- 시크릿(`.env`, 토큰)을 커밋하거나 로그에 출력하지 않는다. 새 환경 변수는 `.env.example`에 키만 추가한다.
  - `.env`는 `.gitignore`, pre-commit 훅(`.githooks/pre-commit`), `verify`의 시크릿 검사 세 곳에서 막는다. 이 장치를 끄거나 우회(`--no-verify`, `git add -f .env`)하지 않는다.
  - `.env` 내용을 출력하는 명령(`cat .env` 등)을 실행하지 않는다.
- 사용자가 보낸 제보 본문을 로그에 남기지 않는다.
- DB 스키마는 `prisma/schema.prisma`를 고치고 `prisma migrate dev`로 마이그레이션 파일을 만든다. 이미 커밋된 마이그레이션은 수정하지 않는다.
- 외부 서비스(Slack, GitHub, LLM) 호출은 인터페이스 뒤에 두고, 테스트에서는 가짜 구현을 쓴다. 테스트가 실제 API를 부르지 않는다.
- 외부 호출은 API 서버의 메시지 처리 안에서 하지 않고, 작업 종류(`JobType`)를 추가해 워커에서 처리한다. 작업은 재시도될 수 있으므로 두 번 실행돼도 문제없게 만든다.
- 설계 결정을 바꾸면 `docs/adr/`에 기록을 추가한다.
- 요청받지 않은 리팩터링이나 의존성 추가를 하지 않는다. 필요하면 먼저 제안한다.
- 실제 게임 정보(이름, 설명, 라벨 설명, 스크린샷)를 공개 레포에 넣지 않는다. 게임 정보는 `GAME_PROFILE`이 가리키는 프로필 파일에만 있다. 공개 예시는 `profiles/example.json`. (ADR 0003)
- 실제 LLM API를 부르는 명령(`pnpm eval` 등)은 비용이 든다. 사용자 승인 없이 실행하지 않는다. smoke는 키를 비우고 실행한다.
- 프롬프트를 바꿀 때는 `src/drafts/prompts/`에 새 버전 파일을 만들고 `PROMPT_VERSION`을 올린다.
