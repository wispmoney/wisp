#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
compose=(docker compose -p wisp-api-development -f docker-compose.dev.yml --env-file .env.development)
[[ ! -f .env.development.local ]] || compose+=(--env-file .env.development.local)
if [[ ${1:-} != up ]]; then exec "${compose[@]}" "$@"; fi
if ! "${compose[@]}" "$@"; then
	# Docker: a container whose port was taken starts without that port, and without an error, the next time.
	"${compose[@]}" rm --force
	exit 1
fi
