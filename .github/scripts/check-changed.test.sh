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
    for name in check-docs check-repo check-suppressions copy-lint check-comments check-email-colours; do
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

test_a_branch_with_another_branch_stacked_on_it_checks_its_own_files() {
    git -C "$SB/repo" checkout -q -b parent
    commit apps/web/src/first.ts
    on_origin parent
    git -C "$SB/repo" checkout -q -b child
    commit apps/web/src/child.ts
    on_origin child
    git -C "$SB/repo" checkout -q parent
    commit apps/web/src/second.ts
    check
    expect_status 0
    expect_linted src/first.ts
    expect_linted src/second.ts
}

test_a_branch_already_on_origin_under_another_name_is_still_checked() {
    git -C "$SB/repo" checkout -q -b local-name
    commit apps/web/src/first.ts
    on_origin other-name
    check
    expect_status 0
    expect_linted src/first.ts
}

test_script_tests_run_from_a_worktrees_push_hook_leave_the_repository_alone() {
    git -C "$SB/repo" worktree add -q -b feature "$SB/worktree"
    mkdir -p "$SB/worktree/apps/web/node_modules/.bin"
    cat >"$SB/worktree/.github/scripts/example.test.mjs" <<'JS'
import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
test('example', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'check-changed-example-'));
    writeFileSync(join(cwd, 'example.txt'), 'example');
    execFileSync('git', ['init', '-q'], {cwd});
    execFileSync('git', ['add', '-A'], {cwd});
});
JS
    git -C "$SB/worktree" add -A
    git -C "$SB/worktree" commit -q -m "change the scripts"
    mkdir "$SB/hooks"
    printf '#!/usr/bin/env bash\nexec bash .github/scripts/check-changed.sh\n' >"$SB/hooks/pre-push"
    chmod +x "$SB/hooks/pre-push"
    status=0
    TMPDIR="$SB" PATH="$SB/bin:$PATH" git -C "$SB/worktree" -c core.hooksPath="$SB/hooks" hook run pre-push >"$SB/out" 2>&1 || status=$?
    expect_status 0
    git -C "$SB/worktree" status --porcelain >"$SB/out" 2>&1
    [[ ! -s $SB/out ]] || fail "the worktree's index changed"
    [[ $(git -C "$SB/repo" config core.bare) == false ]] || fail "the repository became bare"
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
