#!/usr/bin/env bash
# 시크릿이 커밋되지 않았는지 확인한다.
#   ./scripts/check-secrets.sh          추적 중인 모든 파일 검사 (verify, CI)
#   ./scripts/check-secrets.sh --staged 스테이징된 변경만 검사 (pre-commit 훅)
set -euo pipefail

cd "$(dirname "$0")/.."

mode="${1:-all}"
fail=0

if [ "$mode" = "--staged" ]; then
  files="$(git diff --cached --name-only --diff-filter=ACMR)"
else
  files="$(git ls-files)"
fi

# 1) .env 파일 자체 (.env.example 만 허용)
env_files="$(printf '%s\n' "$files" | grep -E '(^|/)\.env(\..+)?$' | grep -vE '(^|/)\.env\.example$' || true)"
if [ -n "$env_files" ]; then
  echo "✘ .env 파일은 커밋할 수 없습니다:" >&2
  printf '  %s\n' $env_files >&2
  fail=1
fi

# 1-1) 공개 예시가 아닌 게임 프로필 (실제 게임 정보가 공개 레포에 들어가지 않도록)
profile_files="$(printf '%s\n' "$files" | grep -E '^profiles/' | grep -vE '^profiles/example\.json$' || true)"
if [ -n "$profile_files" ]; then
  echo "✘ 공개 예시가 아닌 게임 프로필은 커밋할 수 없습니다:" >&2
  printf '  %s\n' $profile_files >&2
  fail=1
fi

# 2) 토큰처럼 보이는 문자열 (Slack, GitHub, Anthropic, 개인 키)
pattern='xox[abpr]-[0-9A-Za-z-]{10,}|xapp-[0-9]-[0-9A-Za-z-]{10,}|gh[pousr]_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,}|sk-ant-[0-9A-Za-z_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'

# 위치(파일:줄)만 출력하고 값은 절대 출력하지 않는다.
if [ "$mode" = "--staged" ]; then
  # 스테이징된 내용(index)을 검사한다.
  hits="$(git grep --cached -lE "$pattern" -- ':!pnpm-lock.yaml' 2>/dev/null || true)"
  if [ -n "$hits" ]; then
    hits="$(printf '%s\n' "$files" | grep -Fxf <(printf '%s\n' "$hits") || true)"
  fi
  locations="$(for f in $hits; do git grep --cached -nE "$pattern" -- "$f" | cut -d: -f1-2; done)"
else
  locations="$(git grep -nE "$pattern" -- ':!pnpm-lock.yaml' | cut -d: -f1-2 || true)"
fi

if [ -n "$locations" ]; then
  echo "✘ 토큰으로 보이는 값이 있습니다 (위치만 표시):" >&2
  printf '%s\n' "$locations" | sed 's/^/  /' >&2
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  exit 1
fi
echo "✔ no secrets found"
