#!/usr/bin/env bash
# shellcheck source-path=SCRIPTDIR
set -Eeuo pipefail
shopt -s inherit_errexit

usage() {
    echo "usage: $(basename "$0") staging <pr-NUMBER|main>" >&2
    echo "       $(basename "$0") <production|staging> [--api TAG] [--web TAG] [--site TAG]" >&2
    exit 2
}

TARGET=${1:-}
[[ $TARGET == production || $TARGET == staging ]] || usage
shift
declare -A REQUESTED=()
WHOLE_TAG=''
if [[ $TARGET == staging && ${1:-} =~ ^(pr-[0-9]+|main)$ ]]; then
    (($# == 1)) || usage
    WHOLE_TAG=$1
    REQUESTED=([api]=$1 [web]=$1 [site]=$1)
    shift
fi
while (($#)); do
    case $1 in
        --api | --web | --site)
            [[ ${2:-} =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || usage
            REQUESTED[${1#--}]=$2
            shift 2
            ;;
        *) usage ;;
    esac
done

log() { echo "deploy[$TARGET]: $*"; }
die() {
    log "ERROR: $*" >&2
    exit 1
}

SCRIPT_DIR=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")
# shellcheck source=targets/staging.env
source "$SCRIPT_DIR/targets/$TARGET.env"
[[ -n $DEFAULT_TAG || ${#REQUESTED[@]} -gt 0 ]] || usage
[[ -z ${REQUESTED[site]:-} || -n ${SITE_HEALTH_URL:-} ]] || die "$TARGET runs no site"
for tag in "${REQUESTED[@]}"; do
    [[ $TARGET != production || $tag != pr-* ]] || die "production never runs a PR image: $tag"
done
# ops/README.md, "Production": the unit timeout covers four of these waits.
WAIT_TIMEOUT=${WAIT_TIMEOUT:-120}

export DOCKER_HOST DOCKER_CONFIG
unset DOCKER_CONTEXT WISP_API_IMAGE WISP_WEB_IMAGE WISP_SITE_IMAGE

mkdir -p "$STATE_DIR"
exec 9>"$STATE_DIR/deploy.lock"
flock -n 9 || {
    log 'another deployment is running'
    ((${#REQUESTED[@]} == 0)) || exit 75
    exit 0
}

compose() {
    docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" --env-file "$ENV_FILE" --env-file "$IMAGES_FILE" "$@"
}

repository() { echo "ghcr.io/wispmoney/$1"; }

retry_pull() {
    local attempt
    for attempt in 1 2 3; do
        "$@" && return 0
        ((attempt < 3)) || return 1
        log "pull failed (attempt $attempt of 3); retrying in $((attempt * 15))s" >&2
        sleep $((attempt * 15))
    done
}

image_status() {
    local repo=wispmoney/$1 token
    token=$(curl --fail --silent --show-error --max-time 30 --retry 3 --retry-all-errors \
        "https://ghcr.io/token?scope=repository:$repo:pull" | sed -nE 's/.*"token":"([^"]+)".*/\1/p') || return 1
    curl --head --silent --show-error --max-time 30 --retry 3 --retry-all-errors --output /dev/null \
        --write-out '%{http_code}' --header "Authorization: Bearer $token" \
        --header 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json' \
        "https://ghcr.io/v2/$repo/manifests/$2"
}

use_main_for_unbuilt_apps() {
    local app http
    local -a unbuilt=()
    for app in api web site; do
        http=$(image_status "$app" "$WHOLE_TAG") || die "could not check $(repository "$app"):$WHOLE_TAG"
        case $http in
            200) ;;
            404) unbuilt+=("$app") ;;
            *) die "could not check $(repository "$app"):$WHOLE_TAG (HTTP $http)" ;;
        esac
    done
    ((${#unbuilt[@]} < ${#REQUESTED[@]})) || die "$WHOLE_TAG has no images: it built none, or they were cleaned up"
    for app in "${unbuilt[@]}"; do
        log "$WHOLE_TAG has no $app image; using main"
        REQUESTED[$app]=main
    done
}

running_image() {
    local ref
    ref=$(docker inspect --format '{{.Config.Image}}' "$COMPOSE_PROJECT-$1-1") || die "no running $1 container"
    [[ $ref == ghcr.io/wispmoney/"$1"@sha256:* ]] || die "running $1 image is not a pinned digest: $ref"
    echo "$ref"
}

resolve() {
    local repo output digest
    repo=$(repository "$1")
    output=$(retry_pull docker pull "$repo:$2") || die "could not pull $repo:$2"
    digest=$(sed -nE 's/^Digest: (sha256:[0-9a-f]{64})$/\1/p' <<<"$output")
    [[ -n $digest ]] || die "no digest for $repo:$2"
    echo "$repo@$digest"
}

image_id() { docker image inspect --format '{{.Id}}' "$1" 2>/dev/null || echo "missing:$1"; }
revision() { docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1" 2>/dev/null || true; }

write_image_lines() {
    local replaced=$1 tmp
    shift
    tmp=$(mktemp "$IMAGES_FILE.XXXXXX") || return 1
    if {
        if [[ -f $IMAGES_FILE ]]; then grep -vE "^WISP_($replaced)_IMAGE=" "$IMAGES_FILE" || (($? == 1)); fi
        (($# == 0)) || printf '%s\n' "$@"
    } >"$tmp" && chmod 600 "$tmp" && mv -- "$tmp" "$IMAGES_FILE"; then
        return 0
    fi
    rm -f -- "$tmp"
    return 1
}

write_images() { write_image_lines 'API|WEB' "WISP_API_IMAGE=$1" "WISP_WEB_IMAGE=$2"; }

run_hook() { bash -Eeuo pipefail -c "$1"; }

answers() {
    local url
    for url; do
        curl --fail --silent --show-error --max-time 10 --retry 5 --retry-delay 2 --retry-all-errors \
            --output /dev/null "$url" || return 1
    done
}
# shellcheck disable=SC2086 # space-separated URL list
healthy() { answers $HEALTH_URLS; }

rollout_site() {
    write_image_lines SITE "WISP_SITE_IMAGE=$1" || return 1
    compose up -d --no-deps --wait --wait-timeout "$WAIT_TIMEOUT" site && answers "$SITE_HEALTH_URL"
}

deploy_site() {
    local previous image=$1
    [[ -n $image ]] || return 0
    previous=$(sed -n 's/^WISP_SITE_IMAGE=//p' "$IMAGES_FILE")
    log "deploying site $(revision "$image") (${image#*@})"
    if rollout_site "$image"; then
        log 'site deployed and healthy'
        return 0
    fi
    if [[ -n $previous ]]; then
        rollout_site "$previous" || die 'SITE ROLLBACK FAILED; the site is unhealthy and needs attention'
        die 'site rolled back to the previous image'
    fi
    compose rm --stop --force site || log 'could not remove the failed site' >&2
    write_image_lines SITE || log 'could not remove the site image line' >&2
    die 'the site failed its first start; it is removed again'
}

# Nginx: resolves the API address at startup.
rollout() {
    write_images "$1" "$2" || return 1
    if [[ $3 == 1 ]]; then
        compose up -d --no-deps --wait --wait-timeout "$WAIT_TIMEOUT" api || return 1
    fi
    compose up -d --no-deps --force-recreate --wait --wait-timeout "$WAIT_TIMEOUT" web || return 1
    healthy
}

tailscale_compose() { docker compose -f "$TAILSCALE_COMPOSE_FILE" "$@"; }

update_pinned() {
    local run=$1 failed_file=$STATE_DIR/failed-pins-$2 service pinned id pins=''
    shift 2
    (($#)) || return 0
    local -a changed=()
    for service; do
        pinned=$("$run" config --images "$service") || die "could not read the $service image from Compose"
        [[ $pinned == *@sha256:* ]] || die "$service image is not pinned to a digest: $pinned"
        pins+="$pinned "
        id=$("$run" ps -a -q "$service") || die "could not list the $service container"
        [[ -n $id && $(docker inspect --format '{{.Config.Image}}' "$id") == "$pinned" ]] || changed+=("$service")
    done
    if [[ $(cat "$failed_file" 2>/dev/null) == "$pins" ]]; then
        log "not deploying: these pins already failed to update (delete $failed_file to retry)"
        ((${#REQUESTED[@]} == 0)) || exit 1
        exit 0
    fi
    rm -f -- "$failed_file"
    ((${#changed[@]})) || return 0
    log "updating ${changed[*]} to the pinned images"
    retry_pull "$run" pull --quiet "${changed[@]}" || die "could not pull ${changed[*]}"
    if [[ " ${changed[*]} " == *' postgres '* && -n ${BEFORE_DATA_CHANGE:-} ]]; then
        log "running pre-deploy step: $BEFORE_DATA_CHANGE"
        run_hook "$BEFORE_DATA_CHANGE" || die "pre-deploy step failed; ${changed[*]} not updated"
    fi
    if ! "$run" up -d --no-deps --wait --wait-timeout "$WAIT_TIMEOUT" "${changed[@]}" || ! healthy; then
        echo "$pins" >"$failed_file"
        die "${changed[*]} unhealthy after the update; there is no automatic rollback"
    fi
    log "updated ${changed[*]}"
}

[[ $WHOLE_TAG != pr-* ]] || use_main_for_unbuilt_apps

site_image=''
[[ -z ${REQUESTED[site]:-} ]] || site_image=$(resolve site "${REQUESTED[site]}")

if ! grep -qs '^WISP_API_IMAGE=' "$IMAGES_FILE"; then
    first_api=$(resolve api "${REQUESTED[api]:-$DEFAULT_TAG}")
    first_web=$(resolve web "${REQUESTED[web]:-$DEFAULT_TAG}")
    log "first start: API $(revision "$first_api") (${first_api#*@}), web $(revision "$first_web") (${first_web#*@})"
    write_images "$first_api" "$first_web" || die 'could not write the deployed images'
    if ! compose up -d --wait --wait-timeout "$WAIT_TIMEOUT" || ! healthy; then
        write_image_lines 'API|WEB' || log 'could not remove the image lines' >&2
        die 'first start failed; the next run starts over'
    fi
    log 'first start: healthy'
    deploy_site "$site_image"
    exit 0
fi

# shellcheck disable=SC2086 # space-separated service list
update_pinned compose app ${PINNED_SERVICES:-}
[[ -z ${TAILSCALE_COMPOSE_FILE:-} ]] || update_pinned tailscale_compose tailscale tailscale

current_api=$(running_image api)
current_web=$(running_image web)

declare -A target=([api]=$current_api [web]=$current_web)
for component in api web; do
    tag=${REQUESTED[$component]:-$DEFAULT_TAG}
    [[ -n $tag ]] || continue
    target[$component]=$(resolve "$component" "$tag")
done

deploy_site "$site_image"

api_changed=0
web_changed=0
[[ $(image_id "${target[api]}") == "$(image_id "$current_api")" ]] && target[api]=$current_api || api_changed=1
[[ $(image_id "${target[web]}") == "$(image_id "$current_web")" ]] && target[web]=$current_web || web_changed=1
if ((!api_changed && !web_changed)); then
    log "no change: API $(revision "$current_api"), web $(revision "$current_web")"
    exit 0
fi

FAILED_FILE=$STATE_DIR/failed-images
if ((${#REQUESTED[@]} == 0)) && [[ $(cat "$FAILED_FILE" 2>/dev/null) == "${target[api]} ${target[web]}" ]]; then
    log "skipping images that already failed to deploy (delete $FAILED_FILE to retry)"
    exit 0
fi

log "deploying API $(revision "${target[api]}") (${target[api]#*@}), web $(revision "${target[web]}") (${target[web]#*@})"
if ((api_changed)) && [[ -n ${BEFORE_DATA_CHANGE:-} ]]; then
    log "running pre-deploy step: $BEFORE_DATA_CHANGE"
    run_hook "$BEFORE_DATA_CHANGE" || die 'pre-deploy step failed; nothing was deployed'
fi

if ! rollout "${target[api]}" "${target[web]}" "$api_changed"; then
    log 'rollout failed; restoring the previous images' >&2
    echo "${target[api]} ${target[web]}" >"$FAILED_FILE"
    if rollout "$current_api" "$current_web" "$api_changed"; then
        die 'rolled back to the previous images (database migrations are not rolled back)'
    fi
    die 'ROLLBACK FAILED; the application is unhealthy and needs attention'
fi
rm -f -- "$FAILED_FILE"
log 'deployed and healthy'

docker image prune --all --force --filter 'label=org.opencontainers.image.source=https://github.com/wispmoney/wisp' >/dev/null || true

if [[ -n ${AFTER_DEPLOY:-} ]]; then
    log "running post-deploy step: $AFTER_DEPLOY"
    run_hook "$AFTER_DEPLOY" || die 'post-deploy step failed; the new images stay deployed'
fi
