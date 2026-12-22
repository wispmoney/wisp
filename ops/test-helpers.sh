# shellcheck shell=bash
# shellcheck disable=SC2034 # read by the test scripts that source this file
OPS_DIR=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")
ROOT=$(mktemp -d "${TMPDIR:-/tmp}/wisp-$(basename -- "$0" .sh).XXXXXX")
trap 'rm -rf -- "$ROOT"' EXIT
SB=''
status=0

digest() { printf 'sha256:%s' "$(printf '%s' "$1" | sha256sum | cut -c1-64)"; }

run_sandboxed() {
    local start
    start=$(wc -l <"$SB/events.log")
    status=0
    env -i HOME="$SB" PATH="$SB/bin:/usr/local/bin:/usr/bin:/bin" FAKE="$SB/fake" "$@" >"$SB/out" 2>&1 || status=$?
    tail -n +"$((start + 1))" "$SB/events.log" >"$SB/run.log"
}

fail() {
    echo "  FAIL: $*" >&2
    echo "  --- output ---" >&2
    sed 's/^/  | /' "$SB/out" >&2 2>/dev/null || true
    echo "  --- events ---" >&2
    sed 's/^/  | /' "$SB/run.log" >&2 2>/dev/null || true
    exit 1
}
expect_status() { [[ $status == "$1" ]] || fail "exit status $status, expected $1"; }
expect_output() { grep -qF -- "$1" "$SB/out" || fail "output lacks: $1"; }
expect_no_event() { ! grep -qE -- "$1" "$SB/run.log" || fail "unexpected event matching: $1"; }

run_tests() {
    local subject=$1 test result failures=0
    local -a tests
    mapfile -t tests < <(declare -F | awk '$3 ~ /^test_/ { print $3 }')
    ((${#tests[@]})) || { echo "$subject tests: none found" >&2; exit 1; }
    for test in "${tests[@]}"; do
        SB=$(mktemp -d "$ROOT/case.XXXXXX")
        mkdir -p "$SB/bin" "$SB/fake"
        : >"$SB/events.log"
        fill_sandbox
        chmod +x "$SB/bin/"*
        # Bash: `set -e` has no effect in a subshell that is an `if` condition.
        set +e
        (set -e; "$test")
        result=$?
        set -e
        if ((result == 0)); then
            echo "ok   ${test#test_}"
        else
            echo "FAIL ${test#test_}"
            failures=$((failures + 1))
        fi
    done
    ((failures == 0)) || { echo "$subject tests: $failures failed" >&2; exit 1; }
    echo "all $subject tests passed"
}
