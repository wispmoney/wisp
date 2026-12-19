#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/secret-scan-range.sh
REPO=$(mktemp -d "${TMPDIR:-/tmp}/secret-scan-range-test.XXXXXX")
trap 'rm -rf -- "$REPO"' EXIT

git -C "$REPO" init -q -b main
git -C "$REPO" config user.email test@example.com
git -C "$REPO" config user.name Test
commit() {
    echo "$1" >>"$REPO/file"
    git -C "$REPO" add file
    git -C "$REPO" commit -q -m "$1"
    git -C "$REPO" rev-parse HEAD
}
passed=$(commit passed)
git -C "$REPO" checkout -q -b side
side=$(commit side)
git -C "$REPO" checkout -q main
commit replaced >/dev/null
commit tip >/dev/null

failures=0
expect() {
    local got
    got=$(cd "$REPO" && "$SCRIPT" "$1")
    if [[ $got != "$2" ]]; then
        echo "FAIL: $3: got '$got', expected '$2'" >&2
        failures=$((failures + 1))
    fi
}

expect "$passed" "$passed..HEAD" "the last passing main commit starts the range, so a replaced run's commits are scanned"
expect '' HEAD "no passing main commit scans the whole history"
expect 0123456789abcdef0123456789abcdef01234567 HEAD "a commit missing from this history scans the whole history"
expect "$side" HEAD "a commit off main's history scans the whole history"

((failures == 0)) || exit 1
echo "secret-scan-range: all cases pass"
