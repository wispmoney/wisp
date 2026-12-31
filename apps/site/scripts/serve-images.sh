#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/../../.."
CLOSED_PORT=${SITE_CLOSED_PORT:-4321}
OPEN_PORT=${SITE_OPEN_PORT:-4322}
UNLISTED_PORT=${SITE_UNLISTED_PORT:-4323}
NAME=${SITE_NAME:-wisp-site}

build() { docker build --file apps/site/Dockerfile.production --tag "$NAME:$1" "${@:2}" .; }
serve() {
    docker rm --force "$NAME-$1" >/dev/null 2>&1 || true
    docker run --detach --name "$NAME-$1" --memory 128m --publish "127.0.0.1:$2:8080" "$NAME:$1" >/dev/null
    curl -fsS --retry 20 --retry-delay 1 --retry-all-errors -o /dev/null "http://localhost:$2/"
    echo "$NAME:$1 on http://localhost:$2/"
}

case ${1:-} in
    build)
        build closed
        build open --build-arg SIGN_UP_OPEN=true --build-arg BANK_SYNC_LIVE=true
        build unlisted --build-arg SYNC_LIST_SHOWN=false
        ;;
    start)
        serve closed "$CLOSED_PORT"
        serve open "$OPEN_PORT"
        serve unlisted "$UNLISTED_PORT"
        rm -rf apps/site/dist
        docker cp "$NAME-closed":/usr/share/nginx/html apps/site/dist
        ;;
    stop) docker rm --force "$NAME-closed" "$NAME-open" "$NAME-unlisted" ;;
    *)
        echo "usage: $(basename "$0") build|start|stop" >&2
        exit 2
        ;;
esac
