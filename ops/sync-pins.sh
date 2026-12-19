#!/usr/bin/env bash
set -Eeuo pipefail
umask 022
# Bash: outside the C locale, regex character ranges can match non-ASCII characters.
export LC_ALL=C

REPO_URL=https://github.com/wispmoney/wisp
# GitHub: raw file URLs by branch are cached and can serve an older file.
SOURCE=${SYNC_PINS_SOURCE:-}
STATE=${STATE_DIRECTORY:-/var/lib/wisp-sync-pins}
declare -A FILES=(
    [ops/production.compose.yml]=${SYNC_PINS_ETC:-/etc/wisp/compose}/production.compose.yml
)
# ops/README.md, "Production": PIN's character ranges stay ASCII.
PIN='^( +)image: ([a-z0-9._/-]+):([A-Za-z0-9._-]+)@(sha256:[0-9a-f]{64})$'

log() { echo "wisp-sync-pins: $*"; }

suffix() { [[ $1 == *-* ]] && echo "${1#*-}"; }

version() { local v=${1#v}; echo "${v%%-*}"; }

current_digest() {
    local repo=$1 token
    [[ ${repo%%/*} != *[.:]* || $repo != */* ]] || return 1
    [[ $repo == */* ]] || repo=library/$repo
    token=$(curl --fail --silent --max-time 10 --max-filesize 64K \
        "https://auth.docker.io/token?service=registry.docker.io&scope=repository:$repo:pull" | jq -r .token) || return 1
    curl --fail --silent --head --max-time 10 -H "Authorization: Bearer $token" \
        -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json' \
        "https://registry-1.docker.io/v2/$repo/manifests/$2" |
        tr -d '\r' | awk 'tolower($1) == "docker-content-digest:" { print $2 }'
}

pin_only_change() {
    local -a old new
    local i indent image tag digest new_tag new_digest
    mapfile -t old <"$1"
    mapfile -t new <"$2"
    ((${#old[@]} == ${#new[@]})) || return 1
    for i in "${!old[@]}"; do
        [[ ${old[i]} == "${new[i]}" ]] && continue
        [[ ${old[i]} =~ $PIN ]] || return 1
        indent=${BASH_REMATCH[1]} image=${BASH_REMATCH[2]} tag=${BASH_REMATCH[3]} digest=${BASH_REMATCH[4]}
        [[ ${new[i]} =~ $PIN ]] || return 1
        [[ ${BASH_REMATCH[1]} == "$indent" && ${BASH_REMATCH[2]} == "$image" ]] || return 1
        new_tag=${BASH_REMATCH[3]} new_digest=${BASH_REMATCH[4]}
        [[ ${tag%%[.-]*} == "${new_tag%%[.-]*}" ]] || return 1
        [[ $(suffix "$tag") == "$(suffix "$new_tag")" ]] || return 1
        if [[ $new_tag == "$tag" ]]; then
            [[ $new_digest != "$digest" ]] || return 1
        else
            [[ $(version "$tag") != "$(version "$new_tag")" ]] || return 1
            [[ $(printf '%s\n' "$(version "$tag")" "$(version "$new_tag")" | sort -V | tail -1) == "$(version "$new_tag")" ]] || return 1
        fi
        [[ $(current_digest "$image" "$new_tag") == "$new_digest" ]] || return 1
    done
}

mkdir -p "$STATE"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

fetch() {
    if [[ -z $SOURCE ]]; then
        local sha
        sha=$(timeout 20 git ls-remote "$REPO_URL" refs/heads/main | cut -f1) || return 1
        [[ $sha =~ ^[0-9a-f]{40}$ ]] || return 1
        SOURCE=https://raw.githubusercontent.com/wispmoney/wisp/$sha
    fi
    local path
    for path in "${!FILES[@]}"; do
        curl --fail --silent --show-error --max-time 15 --retry 1 --max-filesize 1M --output "$tmp/${path##*/}" "$SOURCE/$path" || return 1
    done
}

if ! fetch; then
    log 'could not fetch the Compose files from main; nothing changed'
    if [[ ! -e $STATE/last-fetch ]]; then
        touch "$STATE/last-fetch"
        exit 0
    fi
    [[ -z $(find "$STATE/last-fetch" -mmin -360) && ! -e $STATE/fetch-alerted ]] || exit 0
    touch "$STATE/fetch-alerted"
    log 'main has been unreachable for 6 hours'
    exit 1
fi
touch "$STATE/last-fetch"
rm -f -- "$STATE/fetch-alerted"

pending=''
for path in "${!FILES[@]}"; do
    installed=${FILES[$path]}
    candidate=$tmp/${path##*/}
    cmp -s "$installed" "$candidate" && continue
    # Bash: variables cannot hold NUL bytes, so a NUL hides content from a line comparison.
    if [[ $(tr -d '\0' <"$candidate" | wc -c) == $(wc -c <"$candidate") ]] && pin_only_change "$installed" "$candidate"; then
        install -m 644 "$candidate" "$installed.new"
        mv -f -- "$installed.new" "$installed"
        log "updated image pins in $installed"
    else
        log "$installed differs from main beyond image pins"
        pending+="$path $(sha256sum <"$candidate")"$'\n'
    fi
done

if [[ -z $pending ]]; then
    rm -f -- "$STATE/pending"
    exit 0
fi
log 'an install is pending: sudo ops/install.sh production from a clean origin/main checkout'
[[ $(cat "$STATE/pending" 2>/dev/null) != "$(printf '%s' "$pending")" ]] || exit 0
printf '%s' "$pending" >"$STATE/pending"
exit 1
