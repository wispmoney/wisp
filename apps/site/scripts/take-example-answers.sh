#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/../../.."
api=http://localhost:${WISP_E2E_API_PORT:-3000}
web=http://localhost:${WISP_E2E_WEB_PORT:-5173}
answers=$(mktemp)
trap 'rm -f "$answers"' EXIT
curl -fsS --json '{}' --header "Origin: $web" "$api/test-data/example-answers"
curl -fsS --compressed --output "$answers" "$api/example-answers"
jq -e '.reads | length > 0' "$answers" >/dev/null
# gitleaks: reads a generated series key as a secret.
jq -c '([.. | strings | select(test("^[0-9a-f]{32}$"))] | unique) as $keys
    | reduce range($keys | length) as $nth (tojson; gsub($keys[$nth]; "series-\($nth + 1)"))
    | fromjson' "$answers" >apps/web/preview/answers.json
echo "The example account's answers of $(jq -r .day "$answers")"
