#!/usr/bin/env bash
# Compose would otherwise also read a project name from COMPOSE_PROJECT_NAME (shell or env file) and settings
# from an implicit .env, either of which can aim `down -v` at another checkout's stack. The project and ports
# come only from the shell or .env.development.local, as playwright.config.ts reads them (docs/env-boundaries.md).
set -euo pipefail
cd "$(dirname "$0")/.."
file=.env.development.local
[[ -f $file ]] || file=/dev/null
project=${WISP_E2E_PROJECT:-$(sed -n 's/^WISP_E2E_PROJECT=//p' "$file" | tail -n 1)}
exec env -u COMPOSE_PROJECT_NAME docker compose --env-file "$file" -p "${project:-wisp-web}" -f docker-compose.e2e.yml "$@"
