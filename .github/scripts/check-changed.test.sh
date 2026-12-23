#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPTS_DIR=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")
ROOT=$(mktemp -d "${TMPDIR:-/tmp}/check-changed-test.XXXXXX")
trap 'rm -rf -- "$ROOT"' EXIT

failures=0
SB=''

commit() {
    mkdir -p "$SB/repo/$(dirname -- "$1")"
    echo "${2:-// change}" >>"$SB/repo/$1"
    git -C "$SB/repo" add -- "$1"
    git -C "$SB/repo" commit -q -m "change $1"
}

on_origin() { git -C "$SB/repo" update-ref "refs/remotes/origin/$1" HEAD; }

new_sandbox() {
    SB=$(mktemp -d "$ROOT/case.XXXXXX")
    mkdir -p "$SB/repo/.github/scripts" "$SB/bin"
    git -C "$SB/repo" init -q -b main
    git -C "$SB/repo" config user.email test@example.com
    git -C "$SB/repo" config user.name Test
    local name
    for name in npx npm gitleaks; do
        printf '#!/usr/bin/env bash\necho "%s $*"\n' "$name" >"$SB/bin/$name"
    done
    chmod +x "$SB/bin/"*
    for name in check-docs check-repo copy-lint check-comments; do
        touch "$SB/repo/.github/scripts/$name.mjs"
    done
    cp -- "$SCRIPTS_DIR/check-changed.sh" "$SB/repo/.github/scripts/"
    echo node_modules >"$SB/repo/.gitignore"
    mkdir -p "$SB/repo/apps/web/node_modules/.bin"
    git -C "$SB/repo" add -A
    git -C "$SB/repo" commit -q -m base
    on_origin main
}

check() {
    status=0
    (cd "$SB/repo" && PATH="$SB/bin:$PATH" bash .github/scripts/check-changed.sh) >"$SB/out" 2>&1 || status=$?
}

fail() {
    echo "  FAIL: $*" >&2
    sed 's/^/  | /' "$SB/out" >&2 2>/dev/null || true
    exit 1
}
expect_status() { [[ $status == "$1" ]] || fail "exit status $status, expected $1"; }
expect_linted() { grep -q "^npx .*eslint.* $1" "$SB/out" || fail "not linted: $1"; }
expect_not_linted() { ! grep -q "^npx .*eslint.* $1" "$SB/out" || fail "linted: $1"; }

test_a_branch_from_main_checks_every_file_it_changed() {
    git -C "$SB/repo" checkout -q -b feature
    commit apps/web/src/first.ts
    on_origin feature
    commit apps/web/src/second.ts
    check
    expect_status 0
    expect_linted src/first.ts
    expect_linted src/second.ts
}

test_a_branch_from_another_branch_leaves_out_that_branchs_files() {
    git -C "$SB/repo" checkout -q -b parent
    commit apps/web/src/parent.ts
    on_origin parent
    git -C "$SB/repo" checkout -q -b stacked
    commit apps/web/src/stacked.ts
    check
    expect_status 0
    expect_linted src/stacked.ts
    expect_not_linted src/parent.ts
}

test_a_failing_script_test_fails_a_change_to_the_scripts() {
    git -C "$SB/repo" checkout -q -b feature
    commit .github/scripts/example.test.mjs "import test from 'node:test'; test('example', () => { throw new Error('broken'); });"
    check
    expect_status 1
}

test_the_script_tests_are_left_out_when_no_script_changed() {
    commit .github/scripts/example.test.mjs "import test from 'node:test'; test('example', () => { throw new Error('broken'); });"
    on_origin main
    git -C "$SB/repo" checkout -q -b feature
    commit apps/web/src/first.ts
    check
    expect_status 0
}

tests=$(declare -F | awk '$3 ~ /^test_/ { print $3 }')
for test in $tests; do
    new_sandbox
    if ("$test"); then
        echo "ok   ${test#test_}"
    else
        echo "FAIL ${test#test_}"
        failures=$((failures + 1))
    fi
done
((failures == 0)) || { echo "$failures check-changed.sh test(s) failed" >&2; exit 1; }
echo 'all check-changed.sh tests passed'
