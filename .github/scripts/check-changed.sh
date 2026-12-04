#!/usr/bin/env bash
# CI's lint and format checks, limited to the files a branch changed, for a pre-push hook
# (docs/ci-and-images.md). Usage: check-changed.sh [commit], default HEAD. Prettier and ESLint read
# files and their own config from disk, so the commit must be checked out with no uncommitted
# changes in the apps it touches. Written for Bash 3.2, the version macOS ships.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
commit=$(git -C "$root" rev-parse --verify "${1:-HEAD}^{commit}")
if [[ $commit != "$(git -C "$root" rev-parse HEAD)" ]]; then
	echo "check-changed: ${1:-HEAD} is not checked out; check it out to check it" >&2
	exit 1
fi
base=$(git -C "$root" merge-base HEAD origin/main)
status=0
check() {
	local app=$1 lint=$2 format=$3 file lint_count=0 format_count=0
	local -a lint_files=() format_files=()
	git -C "$root" diff --quiet "$base" HEAD -- "apps/$app" packages/contracts && return 0
	# Untracked files count too: a stray config file changes what Prettier and ESLint load. The web lint
	# rules import .github/scripts/copy-lint.mjs.
	if [[ -n $(git -C "$root" status --porcelain --untracked-files=all -- "apps/$app" packages/contracts .github/scripts) ]]; then
		echo "check-changed: commit or set aside these uncommitted changes first:" >&2
		git -C "$root" status --short --untracked-files=all -- "apps/$app" packages/contracts .github/scripts >&2
		status=1
		return
	fi
	while IFS= read -r -d '' file; do
		file=$(sed -E "s#^apps/$app/##; s#^packages/#../../packages/#" <<<"$file")
		! grep -qE "$lint" <<<"$file" || lint_files[lint_count++]=$file
		! grep -qE "$format" <<<"$file" || format_files[format_count++]=$file
	done < <(git -C "$root" diff -z --name-only --diff-filter=d "$base" HEAD -- "apps/$app" packages/contracts)
	# Bash 3.2 under set -u treats an empty array as unset, so the counts stand in for its length.
	((lint_count + format_count)) || return 0
	if [[ ! -d $root/apps/$app/node_modules ]]; then
		echo "check-changed: apps/$app has no node_modules; run npm ci there" >&2
		status=1
		return
	fi
	(
		cd "$root/apps/$app"
		rc=0
		((format_count == 0)) || npx --no-install prettier --check "${format_files[@]}" || rc=1
		if ((lint_count)); then
			# Type-aware lint resolves generated code: the API's @wisp/contracts declarations, the web route tree.
			if [[ $app == api ]]; then npm run --silent contracts:build || rc=1; else npm run --silent generate-routes || rc=1; fi
			npx --no-install eslint --max-warnings 0 "${lint_files[@]}" || rc=1
		fi
		exit $rc
	) || status=1
}
check web '^((src|test)/.*\.tsx?|public/browser-check\.js)$' '^(src|test)/.*\.(js|jsx|ts|tsx)$'
check api '^(src|test|eslint-rules)/.*\.ts$' '^((src|test)/.*\.ts|eslint-rules/.*\.(js|ts)|\.\./\.\./packages/contracts/(src/.*\.ts|[^/]*\.json))$'
((status == 0)) || echo "check-changed: fix the files above (npm run format, npm run lint in the app) before pushing" >&2
exit $status
