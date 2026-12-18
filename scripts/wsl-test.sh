#!/usr/bin/env bash
# Runs the test suites inside WSL (Ubuntu), as required by CLAUDE.md.
# Windows node_modules contain Windows-native binaries (e.g. argon2), so we sync the
# source to a Linux folder and install Linux dependencies there instead of reusing them.
# Needs: Postgres reachable at the DATABASE_URL in .env (docker compose up -d).
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="$HOME/trainflow-wsl"

mkdir -p "$DEST"
rsync -a --delete \
  --exclude node_modules --exclude .git --exclude dist --exclude src/generated \
  "$SRC/" "$DEST/"

cd "$DEST"
pnpm install --reporter=append-only
pnpm --filter api exec prisma generate
# One script for everything: lint, typecheck, build, unit and e2e tests (same as `pnpm verify`).
pnpm verify
