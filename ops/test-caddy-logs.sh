#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
image=$(sed -n 's/^    image: \(caddy:.*\)/\1/p' production.compose.yml)
container="wisp-caddy-logs-$$"
config=$(mktemp -d)
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -r "$config"' EXIT

# Caddy: a site address that is only a port gets plain HTTP, so no certificate is needed.
sed 's/^app\.wispmoney\.com {/:8081 {/' Caddyfile >"$config/Caddyfile"
grep -q '^:8081 {' "$config/Caddyfile"
chmod 755 "$config"
docker run --detach --name "$container" --add-host web:127.0.0.1 --volume "$config:/etc/caddy:ro" "$image" >/dev/null

request() {
    docker exec "$container" wget -q -O /dev/null --post-data 'List-Unsubscribe=One-Click' "http://127.0.0.1:8081$1" 2>/dev/null || true
}
for _ in $(seq 1 50); do
    request /api/unreachable-web
    docker logs "$container" 2>&1 | grep -q '"uri":"/api/unreachable-web"' && break
    sleep 0.2
done
request /api/import-reminders/one-click-unsubscribe/example-code

logs=$(docker logs "$container" 2>&1)
for logged in '"uri":"/api/unreachable-web"' '"uri":"/api/import-reminders/one-click-unsubscribe/'; do
    grep -qF "$logged" <<<"$logs" || { echo "Caddy did not log $logged" >&2; exit 1; }
done
if grep -qF example-code <<<"$logs"; then
    echo 'Caddy logged the code of an unsubscribe address' >&2
    exit 1
fi
echo 'caddy logs keep no unsubscribe code: PASS'
