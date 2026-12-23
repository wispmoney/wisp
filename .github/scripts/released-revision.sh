#!/usr/bin/env bash
set -euo pipefail
repo=$1 tag=$2
# shellcheck source=.github/scripts/ghcr.sh
source "$(dirname -- "$0")/ghcr.sh"
ghcr_login "$repo"
code=$(ghcr_manifest "$tag" -sS -o /dev/null -w '%{http_code}' -I)
if [[ $code == 404 ]]; then
    echo "$repo:$tag does not exist" >&2
    exit 3
fi
manifest=$(ghcr_manifest "$tag" -fsSL)
if jq -e '.manifests' <<<"$manifest" >/dev/null; then
    digest=$(jq -r '[.manifests[] | select(.platform.os == "linux" and .platform.architecture == "amd64")][0].digest' <<<"$manifest")
    manifest=$(ghcr_manifest "$digest" -fsSL)
fi
ghcr_get "blobs/$(jq -r .config.digest <<<"$manifest")" 'application/json' -fsSL | jq -r '.config.Labels["org.opencontainers.image.revision"] // empty'
