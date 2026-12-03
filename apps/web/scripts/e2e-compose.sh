#!/usr/bin/env bash
# docker compose for the web E2E stack, with this checkout's project and ports from .env.development.local
# (docs/env-boundaries.md). A COMPOSE_PROJECT_NAME left in the shell would outrank the file's project, and
# `down -v` would then delete another checkout's database.
set -euo pipefail
cd "$(dirname "$0")/.."
args=(-f docker-compose.e2e.yml)
[[ ! -f .env.development.local ]] || args=(--env-file .env.development.local "${args[@]}")
exec env -u COMPOSE_PROJECT_NAME docker compose "${args[@]}" "$@"
