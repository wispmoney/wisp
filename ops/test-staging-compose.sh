#!/usr/bin/env bash
set -Eeuo pipefail

OPS_DIR=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")
COMPOSE_FILE="$OPS_DIR/staging/docker-compose.yml"
ENV_FILE=$(mktemp "${TMPDIR:-/tmp}/wisp-test-staging-compose.XXXXXX")
trap 'rm -f -- "$ENV_FILE"' EXIT

SWITCHES=(BANKING_INTEGRATION_ENABLED AI_CATEGORIZATION_ENABLED AI_CATEGORIZATION_WEB_SEARCH_ENABLED FILE_IMPORT_MAPPER_ENABLED)
PROVIDER_KEYS=(ANTHROPIC_API_KEY BRAVE_SEARCH_API_KEY LOGO_DEV_SECRET_KEY ENABLE_BANKING_PRIVATE_KEY_B64 ENABLE_BANKING_PRIVATE_KEY_PATH)

cat -- "$OPS_DIR/staging/staging.env.example" >"$ENV_FILE"
printf '%s=synthetic-value\n' "${PROVIDER_KEYS[@]}" >>"$ENV_FILE"

literal=$(docker compose -f "$COMPOSE_FILE" config --no-interpolate --no-env-resolution --format json | jq -r '
    .services.api as $api
    | ($api.environment // {}) as $env
    | ($ARGS.positional[]
        | select($env[.] != "false")
        | "\(.) must be hard-coded to false, not \($env[.] // "unset")"),
      (select($env.MERCHANT_LOGOS_ENABLED != "false" and $env.MERCHANT_LOGOS_CACHED_ONLY != "true")
        | "MERCHANT_LOGOS_CACHED_ONLY must be hard-coded to true while merchant logos are on"),
      (select($api.env_file != null) | "the staging API must not read an env file")
' --args "${SWITCHES[@]}")

resolved=$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" config --format json | jq -r '
    (.services.api.environment // {}) as $env
    | $ARGS.positional[] | select(. as $key | $env | has($key)) | "\(.) must not reach the staging API"
' --args "${PROVIDER_KEYS[@]}")

problems=$(printf '%s\n%s' "$literal" "$resolved" | sed '/^$/d')
if [[ -n $problems ]]; then
    printf 'staging Compose: %s\n' "$problems" >&2
    exit 1
fi
echo 'staging Compose: banking and AI switches are off and no provider key reaches the API'
