#!/usr/bin/env bash
# Runs CI's Prettier and ESLint checks on the web and API files this branch changes since it left
# origin/main, in seconds rather than a full run. Meant for a pre-push hook; see docs/ci-and-images.md.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
base=$(git -C "$root" merge-base HEAD origin/main)
changed() { git -C "$root" diff --name-only --diff-filter=d "$base" HEAD -- "$@"; }
status=0
# Each app's own lint:check and format:check globs, relative to the app.
check() {
	local app=$1 lint=$2 format=$3 files
	mapfile -t files < <(changed "apps/$app" packages/contracts | sed -E "s#^apps/$app/##; s#^packages/#../../packages/#")
	local -a lint_files format_files
	mapfile -t lint_files < <(printf '%s\n' "${files[@]}" | grep -E "$lint" || true)
	mapfile -t format_files < <(printf '%s\n' "${files[@]}" | grep -E "$format" || true)
	((${#lint_files[@]} + ${#format_files[@]})) || return 0
	if [[ ! -d $root/apps/$app/node_modules ]]; then
		echo "check-changed: apps/$app has no node_modules; run npm ci there" >&2
		status=1
		return
	fi
	(
		cd "$root/apps/$app"
		rc=0
		((${#format_files[@]} == 0)) || npx --no-install prettier --check "${format_files[@]}" || rc=1
		((${#lint_files[@]} == 0)) || npx --no-install eslint --max-warnings 0 "${lint_files[@]}" || rc=1
		exit $rc
	) || status=1
}
check web '^(src|test)/.*\.tsx?$' '^(src|test)/.*\.(js|jsx|ts|tsx)$'
check api '^(src|test|eslint-rules)/.*\.ts$' '^((src|test)/.*\.ts|eslint-rules/.*\.(js|ts)|\.\./\.\./packages/contracts/(src/.*\.ts|[^/]*\.json))$'
((status == 0)) || echo "check-changed: fix the files above (npm run format, npm run lint in the app) before pushing" >&2
exit $status
