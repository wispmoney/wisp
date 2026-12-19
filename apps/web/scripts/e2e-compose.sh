#!/usr/bin/env bash
# Compose: takes a project name from COMPOSE_PROJECT_NAME (shell or env file) and settings from an implicit .env.
set -euo pipefail
cd "$(dirname "$0")/.."
file=.env.development.local
[[ -f $file ]] || file=/dev/null
compose=(env -u COMPOSE_PROJECT_NAME docker compose --env-file "$file" -f docker-compose.e2e.yml)
read -r project expected < <("${compose[@]}" config --format json |
	node -e 'const c = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(c.name, c["x-project"])')
if [[ $project != "$expected" ]]; then
	echo "e2e-compose: Compose resolves the project as $project, but WISP_E2E_PROJECT is $expected; remove COMPOSE_PROJECT_NAME from $file" >&2
	exit 1
fi
exec "${compose[@]}" "$@"
