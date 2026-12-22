# shellcheck shell=bash

ghcr_login() {
    GHCR_REPO=$1
    GHCR_TOKEN=$(curl -fsS -m 30 "https://ghcr.io/token?scope=repository:$GHCR_REPO:pull" | jq -r .token)
}

ghcr_get() {
    local path=$1 accept=$2
    shift 2
    curl -m 30 "$@" -H "Authorization: Bearer $GHCR_TOKEN" -H "Accept: $accept" "https://ghcr.io/v2/$GHCR_REPO/$path"
}

ghcr_manifest() {
    local reference=$1
    shift
    ghcr_get "manifests/$reference" 'application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json' "$@"
}
