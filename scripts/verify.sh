#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

export CI=1
export NEXT_TELEMETRY_DISABLED=1

echo "==> [1/4] TypeScript check (tsc --noEmit)"
npm run typecheck

echo "==> [2/4] ESLint check (npm run lint)"
npm run lint

echo "==> [3/4] Unit & security tests (vitest run)"
npm test

echo "==> [4/4] Production build (next build)"
npm run build

echo "==> OK: all verification checks passed."
