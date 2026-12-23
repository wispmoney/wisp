#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPTS_DIR=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")
ROOT=$(mktemp -d "${TMPDIR:-/tmp}/released-image-test.XXXXXX")
trap 'rm -rf -- "$ROOT"' EXIT

INDEX=application/vnd.oci.image.index.v1+json
DOCKER_LIST=application/vnd.docker.distribution.manifest.list.v2+json
MANIFEST=application/vnd.oci.image.manifest.v1+json
DOCKER_MANIFEST=application/vnd.docker.distribution.manifest.v2+json

mkdir -p "$ROOT/bin" "$ROOT/registry/manifests" "$ROOT/registry/blobs"
cat >"$ROOT/bin/curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
head='' code='' fails='' auth='' accept=''
while (($#)); do
    case $1 in
        -o | -m) shift ;;
        -w) code=1; shift ;;
        -H)
            case $2 in
                'Authorization: '*) auth=${2#*: } ;;
                'Accept: '*) accept=${2#*: } ;;
            esac
            shift
            ;;
        -*)
            [[ $1 != *I* ]] || head=1
            [[ $1 != *f* ]] || fails=1
            ;;
        *) url=$1 ;;
    esac
    shift
done
if [[ $url == 'https://ghcr.io/token?scope=repository:example/api:pull' ]]; then
    echo '{"token":"synthetic"}'
    exit
fi
path=$REGISTRY/${url#https://ghcr.io/v2/example/api/}
status=200
[[ -f $path ]] || status=404
[[ $auth == 'Bearer synthetic' ]] || status=401
[[ $url != */manifests/* || $accept == "$MANIFEST_TYPES" ]] || status=406
if [[ -n $code ]]; then
    printf '%s' "$status"
elif [[ $status != 200 ]]; then
    [[ -z $fails ]] || exit 22
elif [[ -n $head ]]; then
    printf 'HTTP/2 200\r\nDocker-Content-Digest: sha256:tagged\r\n\r\n'
else
    cat "$path"
fi
STUB
chmod +x "$ROOT/bin/curl"

platform() { printf '{"digest":"sha256:%s","platform":{"os":"linux","architecture":"%s"}}' "$1" "$1"; }
echo "{\"manifests\":[$(platform arm64),$(platform amd64)]}" >"$ROOT/registry/manifests/index"
echo '{"config":{"digest":"sha256:arm"}}' >"$ROOT/registry/manifests/sha256:arm64"
echo '{"config":{"digest":"sha256:labelled"}}' | tee "$ROOT/registry/manifests/sha256:amd64" >"$ROOT/registry/manifests/single"
echo '{"config":{"digest":"sha256:bare"}}' >"$ROOT/registry/manifests/unlabelled"
echo '{"config":{"Labels":{"org.opencontainers.image.revision":"0123abc"}}}' >"$ROOT/registry/blobs/sha256:labelled"
echo '{"config":{}}' >"$ROOT/registry/blobs/sha256:bare"

failures=0
expect() {
    local script=$1 tag=$2 want_status=$3 want_output=$4 status=0 got
    got=$(env -i PATH="$ROOT/bin:/usr/local/bin:/usr/bin:/bin" REGISTRY="$ROOT/registry" \
        MANIFEST_TYPES="$INDEX,$DOCKER_LIST,$MANIFEST,$DOCKER_MANIFEST" \
        "$SCRIPTS_DIR/$script" example/api "$tag" 2>&1) || status=$?
    [[ $status == "$want_status" && $got == "$want_output" ]] || {
        echo "FAIL: $script $tag: exit $status, '$got'; expected exit $want_status, '$want_output'" >&2
        failures=$((failures + 1))
    }
}

expect released-digest.sh index 0 sha256:tagged
expect released-digest.sh missing 22 ''
expect released-revision.sh index 0 0123abc
expect released-revision.sh single 0 0123abc
expect released-revision.sh unlabelled 0 ''
expect released-revision.sh missing 3 'example/api:missing does not exist'

((failures == 0)) || exit 1
echo 'released-image: all cases pass'
