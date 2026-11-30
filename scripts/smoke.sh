#!/usr/bin/env bash
# 빌드한 서버를 실제 DB에 붙여 띄우고 /health 응답을 확인한다.
# 단위 테스트가 잡지 못하는 문제(모듈 로딩, DB 연결, 환경 변수)를 잡기 위한 것.
# 필요 조건: `pnpm db:up` 으로 DB가 떠 있고 `.env` 가 있어야 한다.
set -euo pipefail

cd "$(dirname "$0")/.."

PORT="${PORT:-3999}"
LOG="$(mktemp)"

pnpm build >/dev/null

PORT="$PORT" node dist/main >"$LOG" 2>&1 &
PID=$!
trap 'kill "$PID" 2>/dev/null || true; rm -f "$LOG"' EXIT

for _ in $(seq 1 20); do
  if body="$(curl -sf "localhost:$PORT/health")"; then
    if [ "$body" = '{"status":"ok"}' ]; then
      printf '\033[32m✔ smoke passed\033[0m\n'
      exit 0
    fi
    echo "unexpected body: $body" >&2
    exit 1
  fi
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "server exited:" >&2
    cat "$LOG" >&2
    exit 1
  fi
  sleep 1
done

echo "server did not respond on :$PORT" >&2
cat "$LOG" >&2
exit 1
