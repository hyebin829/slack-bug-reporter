#!/usr/bin/env bash
# 빌드한 API 서버와 워커를 실제 DB에 붙여 띄워 본다.
# 단위 테스트가 잡지 못하는 문제(모듈 로딩, DB 연결, 환경 변수)를 잡기 위한 것.
# 필요 조건: `pnpm db:up` 으로 DB가 떠 있고 `.env` 가 있어야 한다. (CI는 환경 변수로 준다)
#
# 개발용 데이터와 섞이지 않도록 같은 DB 안의 테스트 전용 스키마(test)에서 실행한다.
# 로컬에서 개발용 서버·워커를 켜 둔 채로 실행해도 서로 영향이 없다.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -z "${DATABASE_URL:-}" ] && [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
: "${DATABASE_URL:?DATABASE_URL is not set}"

# smoke는 실제 LLM을 부르지 않는다. .env에 키가 있어도 비운다. (비용 방지)
# test 스키마에 통합 테스트가 남긴 초안 작업이 있어도 워커가 가져가지 않는다.
export ANTHROPIC_API_KEY=

# 접속 주소의 schema 값만 test로 바꾼다. (주소는 출력하지 않는다)
DATABASE_URL="$(node -e '
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema", "test");
  process.stdout.write(url.toString());
')"
export DATABASE_URL
# 통합 테스트는 테이블을 비우므로, 대상이 test 스키마인지 한 번 더 확인한다.
case "$DATABASE_URL" in
  *schema=test*) ;;
  *) echo "refusing to run on a non-test schema" >&2; exit 1 ;;
esac

PORT="${PORT:-3999}"
SERVER_LOG="$(mktemp)"
WORKER_LOG="$(mktemp)"
PIDS=()
# 빈 배열을 "${PIDS[@]}"로 쓰면 macOS 기본 bash(3.2)는 set -u 에서 에러를 낸다.
trap 'kill ${PIDS[@]+"${PIDS[@]}"} 2>/dev/null || true; rm -f "$SERVER_LOG" "$WORKER_LOG"' EXIT

fail() {
  echo "$1" >&2
  cat "$2" >&2
  exit 1
}

pnpm build >/dev/null

# test 스키마에 아직 적용되지 않은 마이그레이션을 적용한다. (데이터는 지우지 않음)
# 빈 DB에 처음부터 적용하는 검증은 CI가 매번 새 DB로 한다.
pnpm exec prisma migrate deploy >/dev/null

# DB 통합 테스트 (중복 저장 방지, 작업 큐 쿼리). 같은 테이블을 쓰므로 순서대로 실행한다.
pnpm exec jest --config ./test/jest-int.json --runInBand

# 1) API 서버: /health 응답 확인. 슬랙 토큰이 있으면 슬랙에도 연결한다.
PORT="$PORT" node dist/main >"$SERVER_LOG" 2>&1 &
SERVER_PID=$!
PIDS+=("$SERVER_PID")

ok=false
for _ in $(seq 1 20); do
  if body="$(curl -sf "localhost:$PORT/health")"; then
    [ "$body" = '{"status":"ok"}' ] || fail "unexpected body: $body" "$SERVER_LOG"
    ok=true
    break
  fi
  kill -0 "$SERVER_PID" 2>/dev/null || fail "server exited:" "$SERVER_LOG"
  sleep 1
done
$ok || fail "server did not respond on :$PORT" "$SERVER_LOG"

# 2) 워커: 시작 로그가 찍히고, 종료 신호를 받으면 정상 종료하는지 확인한다.
node dist/worker >"$WORKER_LOG" 2>&1 &
WORKER_PID=$!
PIDS+=("$WORKER_PID")

ok=false
for _ in $(seq 1 20); do
  if grep -q 'Worker started' "$WORKER_LOG"; then
    ok=true
    break
  fi
  kill -0 "$WORKER_PID" 2>/dev/null || fail "worker exited:" "$WORKER_LOG"
  sleep 1
done
$ok || fail "worker did not start" "$WORKER_LOG"

# 키가 없으면 초안 작업을 가져가지 않고 경고만 남겨야 한다.
grep -q 'Not configured, jobs will stay pending: .*DRAFT_ISSUE' "$WORKER_LOG" ||
  fail "worker should report DRAFT_ISSUE as not configured" "$WORKER_LOG"

kill -TERM "$WORKER_PID"
for _ in $(seq 1 10); do
  kill -0 "$WORKER_PID" 2>/dev/null || break
  sleep 1
done
kill -0 "$WORKER_PID" 2>/dev/null && fail "worker did not stop on SIGTERM" "$WORKER_LOG"
wait "$WORKER_PID" || fail "worker exited with an error on SIGTERM" "$WORKER_LOG"

printf '\033[32m✔ smoke passed\033[0m\n'
