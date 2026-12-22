#!/usr/bin/env bash
# shellcheck source-path=SCRIPTDIR
set -Eeuo pipefail

# shellcheck source=test-helpers.sh
source "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/test-helpers.sh"
TOKEN=github_pat_example0000000000

fill_sandbox() {
    cat >"$SB/bin/curl" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$@" >"$FAKE/args"
cat >"$FAKE/config"
printf '%s' "$(cat "$FAKE/status")"
EOF
}

run() {
    echo "$1" >"$SB/fake/status"
    run_sandboxed RELEASE_TRIGGER_TOKEN="${2-$TOKEN}" "$OPS_DIR/release-trigger.sh"
}

test_starts_the_release_workflow_on_main() {
    run 204
    expect_status 0
    grep -qx 'https://api.github.com/repos/wispmoney/wisp/actions/workflows/release.yml/dispatches' "$SB/fake/args" || fail "wrong endpoint"
    grep -q '"ref":"main"' "$SB/fake/args" || fail "not dispatched on main"
    grep -q "Authorization: Bearer $TOKEN" "$SB/fake/config" || fail "token not sent in the request config"
    ! grep -q "$TOKEN" "$SB/fake/args" || fail "token appears in curl's arguments"
}

test_refused_dispatch_exits_with_an_error() {
    run 401
    expect_status 1
    expect_output 'HTTP 401'
}

test_missing_token_exits_with_an_error_and_sends_nothing() {
    run 204 ''
    expect_status 1
    [[ ! -e $SB/fake/args ]] || fail "a request was sent without a token"
}

run_tests release-trigger
