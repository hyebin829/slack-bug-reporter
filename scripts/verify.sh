#!/usr/bin/env bash
# 커밋 전에, 그리고 AI가 코드를 수정한 뒤에 항상 실행한다.
# 하나라도 실패하면 멈춘다. DB 없이 돌아야 한다.
set -euo pipefail

cd "$(dirname "$0")/.."

step() { printf '\n\033[1m▶ %s\033[0m\n' "$1"; }

step "secrets"
./scripts/check-secrets.sh

step "prisma generate"
pnpm exec prisma generate >/dev/null

step "format check"
pnpm exec prettier --check "src/**/*.ts" "test/**/*.ts"

step "lint"
pnpm exec eslint "{src,test}/**/*.ts" --max-warnings 0

step "typecheck"
pnpm exec tsc --noEmit -p tsconfig.json

step "unit test"
pnpm exec jest --passWithNoTests

step "e2e test"
pnpm exec jest --config ./test/jest-e2e.json

printf '\n\033[32m✔ verify passed\033[0m\n'
