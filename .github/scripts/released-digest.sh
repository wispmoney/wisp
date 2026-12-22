#!/usr/bin/env bash
set -euo pipefail
repo=$1 tag=$2
# shellcheck source=.github/scripts/ghcr.sh
source "$(dirname -- "$0")/ghcr.sh"
ghcr_login "$repo"
digest=$(ghcr_manifest "$tag" -fsSI |
    tr -d '\r' | awk 'tolower($1) == "docker-content-digest:" { print $2 }')
[[ $digest == sha256:* ]] || { echo "$repo:$tag has no readable digest" >&2; exit 1; }
echo "$digest"
