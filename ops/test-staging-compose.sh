#!/usr/bin/env bash
# Offline check that staging makes no bank calls and no model calls: renders the staging Compose file
# with its env template plus every banking and AI switch and provider key turned on, and expects the
# API's environment to hold the switches off and no provider key. Needs `docker compose` and `jq`;
# no daemon is used.
#
#   ops/test-staging-compose.sh
set -Eeuo pipefail

OPS_DIR=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")
ENV_FILE=$(mktemp "${TMPDIR:-/tmp}/wisp-test-staging-compose.XXXXXX")
trap 'rm -f -- "$ENV_FILE"' EXIT

cat -- "$OPS_DIR/staging/staging.env.example" >"$ENV_FILE"
cat >>"$ENV_FILE" <<'EOF'
BANKING_INTEGRATION_ENABLED=true
AI_CATEGORIZATION_ENABLED=true
AI_CATEGORIZATION_WEB_SEARCH_ENABLED=true
FILE_IMPORT_MAPPER_ENABLED=true
MERCHANT_LOGOS_ENABLED=true
ANTHROPIC_API_KEY=synthetic-anthropic-key
BRAVE_SEARCH_API_KEY=synthetic-brave-key
LOGO_DEV_SECRET_KEY=synthetic-logo-key
ENABLE_BANKING_PRIVATE_KEY_B64=c3ludGhldGlj
ENABLE_BANKING_PRIVATE_KEY_PATH=/run/secrets/synthetic.pem
EOF

problems=$(docker compose -f "$OPS_DIR/staging/docker-compose.yml" --env-file "$ENV_FILE" config --format json | jq -r '
    .services.api as $api
    | ($api.environment // {}) as $env
    | (["BANKING_INTEGRATION_ENABLED", "AI_CATEGORIZATION_ENABLED", "AI_CATEGORIZATION_WEB_SEARCH_ENABLED", "FILE_IMPORT_MAPPER_ENABLED"][]
        | select($env[.] != "false")
        | "\(.) must be hard-coded to false, not \($env[.] // "unset")"),
      (["MERCHANT_LOGOS_ENABLED"][]
        | select(($env[.] // "false") != "false")
        | "\(.) must be unset or false, not \($env[.])"),
      (["ANTHROPIC_API_KEY", "BRAVE_SEARCH_API_KEY", "LOGO_DEV_SECRET_KEY", "ENABLE_BANKING_PRIVATE_KEY_B64", "ENABLE_BANKING_PRIVATE_KEY_PATH"][]
        | . as $key | select($env | has($key))
        | "\(.) must not reach the staging API"),
      (select($api.env_file != null) | "the staging API must not read an env file")
')

if [[ -n $problems ]]; then
    printf 'staging Compose: %s\n' "$problems" >&2
    exit 1
fi
echo 'staging Compose: banking and AI switches are off and no provider key reaches the API'
