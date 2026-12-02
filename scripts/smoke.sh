#!/usr/bin/env bash
# 빌드한 API 서버와 워커를 실제 DB에 붙여 띄워 본다.
# 단위 테스트가 잡지 못하는 문제(모듈 로딩, DB 연결, 환경 변수)를 잡기 위한 것.
# 필요 조건: `pnpm db:up` 으로 DB가 떠 있고 `.env` 가 있어야 한다.
set -euo pipefail

cd "$(dirname "$0")/.."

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

# DB 통합 테스트 (중복 저장 방지, 작업 큐 쿼리). 같은 DB를 쓰므로 순서대로 실행한다.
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

kill -TERM "$WORKER_PID"
for _ in $(seq 1 10); do
  kill -0 "$WORKER_PID" 2>/dev/null || break
  sleep 1
done
kill -0 "$WORKER_PID" 2>/dev/null && fail "worker did not stop on SIGTERM" "$WORKER_LOG"
wait "$WORKER_PID" || fail "worker exited with an error on SIGTERM" "$WORKER_LOG"

printf '\033[32m✔ smoke passed\033[0m\n'
