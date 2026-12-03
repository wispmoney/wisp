#!/usr/bin/env bash
# CI's lint and format checks, limited to the files this branch changed, for a pre-push hook
# (docs/ci-and-images.md). Prettier and ESLint read files from disk, so the files must match HEAD.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
base=$(git -C "$root" merge-base HEAD origin/main)
status=0
check() {
	local app=$1 lint=$2 format=$3 files lint_files format_files dirty
	mapfile -t files < <(git -C "$root" diff --name-only --diff-filter=d "$base" HEAD -- "apps/$app" packages/contracts)
	((${#files[@]})) || return 0
	mapfile -t dirty < <(git -C "$root" status --porcelain -- "${files[@]}" | cut -c4-)
	if ((${#dirty[@]})); then
		echo "check-changed: commit or set aside these changes first, so the check sees what is pushed:" >&2
		printf '  %s\n' "${dirty[@]}" >&2
		status=1
		return
	fi
	# Paths relative to the app, as its lint:check and format:check globs see them.
	mapfile -t files < <(printf '%s\n' "${files[@]}" | sed -E "s#^apps/$app/##; s#^packages/#../../packages/#")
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
		if ((${#lint_files[@]})); then
			# The API's type-aware lint resolves @wisp/contracts through its built declarations.
			[[ $app != api ]] || npm run --silent contracts:build || rc=1
			npx --no-install eslint --max-warnings 0 "${lint_files[@]}" || rc=1
		fi
		exit $rc
	) || status=1
}
check web '^(src|test)/.*\.tsx?$' '^(src|test)/.*\.(js|jsx|ts|tsx)$'
check api '^(src|test|eslint-rules)/.*\.ts$' '^((src|test)/.*\.ts|eslint-rules/.*\.(js|ts)|\.\./\.\./packages/contracts/(src/.*\.ts|[^/]*\.json))$'
((status == 0)) || echo "check-changed: fix the files above (npm run format, npm run lint in the app) before pushing" >&2
exit $status
