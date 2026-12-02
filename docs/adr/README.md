# Architecture Decision Records

설계 결정을 하나씩 기록한다. 파일 이름은 `NNNN-짧은-제목.md`.

각 기록에는 배경(무엇을 비교했나), 결정, 영향(무엇을 감수하나)을 쓴다.
결정을 바꿀 때는 기존 파일을 고치지 않고 새 기록을 추가한 뒤, 기존 기록의 상태를 "대체됨 (NNNN)"으로 바꾼다.

| 번호 | 제목 | 상태 |
|---|---|---|
| [0001](0001-use-prisma.md) | DB 접근에 Prisma를 쓴다 | 채택 |
| [0002](0002-postgres-job-queue.md) | 작업 큐를 PostgreSQL 테이블로 만든다 | 채택 |
