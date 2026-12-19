#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPTS_DIR=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")
REPO=$(mktemp -d "${TMPDIR:-/tmp}/secret-scan-range-test.XXXXXX")
trap 'rm -rf -- "$REPO"' EXIT

git -C "$REPO" init -q -b main
git -C "$REPO" config user.email test@example.com
git -C "$REPO" config user.name Test
mkdir -p "$REPO/scripts"
cp -- "$SCRIPTS_DIR/secret-scan-range.sh" "$REPO/scripts/"
cat >"$REPO/scripts/last-passed-main.sh" <<'STUB'
#!/usr/bin/env bash
[[ -z ${LOOKUP_FAILS:-} ]] || exit 1
echo "${LAST_PASSED:-}"
STUB
chmod +x "$REPO/scripts/"*.sh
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
fail() {
    echo "FAIL: $*" >&2
    failures=$((failures + 1))
}
range_for() {
    local got
    got=$(cd "$REPO" && LAST_PASSED=$1 scripts/secret-scan-range.sh example/repo) || fail "$3: exited non-zero"
    [[ $got == "$2" ]] || fail "$3: got '$got', expected '$2'"
}

range_for "$passed" "$passed..HEAD" "the last passing main commit starts the range, so a replaced run's commits are scanned"
range_for '' HEAD "no passing main commit scans the whole history"
range_for 0123456789abcdef0123456789abcdef01234567 HEAD "a commit missing from this history scans the whole history"
range_for "$side" HEAD "a commit off main's history scans the whole history"
if (cd "$REPO" && LOOKUP_FAILS=1 scripts/secret-scan-range.sh example/repo >/dev/null 2>&1); then
    fail "a failed lookup exits zero, so the scan would run on a guessed range"
fi

((failures == 0)) || exit 1
echo "secret-scan-range: all cases pass"
