@AGENTS.md

## 작업 절차 (superpowers)

아래 상황에서는 사용자가 부르지 않아도 해당 스킬을 먼저 실행한다.

| 상황 | 스킬 |
|---|---|
| 로드맵 단계(3, 4단계) 시작 | brainstorming → writing-plans |
| 판단이 들어가는 로직 구현 (큐, 재시도, LLM 입출력 처리) | test-driven-development |
| 버그, 테스트 실패 | systematic-debugging |
| "끝났다"고 말하기 전 | verification-before-completion |
| 단계 단위 PR 올리기 전 | requesting-code-review |

- 설계 결과는 ADR로 남기고, 계획 문서(`docs/superpowers/`)는 커밋하지 않는다.
- 모듈 등록·설정 같은 연결 코드는 테스트 먼저 쓰지 않고 smoke로 확인한다.
- 커밋은 사용자가 요청할 때만 한다. push와 PR은 매번 확인받는다.
