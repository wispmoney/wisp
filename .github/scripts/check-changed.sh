#!/usr/bin/env bash
# macOS: ships Bash 3.2.
set -euo pipefail
# Git: sets GIT_DIR for a hook in a linked worktree, and every git command below, tests included, would use it.
while read -r variable; do unset "$variable"; done < <(git rev-parse --local-env-vars)
root=$(git rev-parse --show-toplevel)
commit=$(git -C "$root" rev-parse --verify "${1:-HEAD}^{commit}")
if [[ $commit != "$(git -C "$root" rev-parse HEAD)" ]]; then
	echo "check-changed: ${1:-HEAD} is not checked out; check it out to check it" >&2
	exit 1
fi
closest_origin_branch() {
	local own closest=refs/remotes/origin/main fewest missing ref
	local -a started_later=(--no-contains HEAD)
	own=refs/remotes/origin/$(git -C "$root" symbolic-ref -q --short HEAD) || true
	! git -C "$root" rev-parse -q --verify "$own" >/dev/null || started_later+=(--no-contains "$own")
	fewest=$(git -C "$root" rev-list --count "$closest..HEAD")
	while read -r _ missing ref; do
		if ((missing < fewest)); then
			closest=$ref
			fewest=$missing
		fi
	done < <(git -C "$root" for-each-ref "${started_later[@]}" --format='%(ahead-behind:HEAD) %(refname)' refs/remotes/origin)
	echo "$closest"
}
base=$(git -C "$root" merge-base HEAD "$(closest_origin_branch)")
status=0
refuse_uncommitted() {
	[[ -n $(git -C "$root" status --porcelain "$@") ]] || return 0
	echo "check-changed: commit or set aside these uncommitted changes first:" >&2
	git -C "$root" status --short "$@" >&2
	status=1
	return 1
}
check() {
	local app=$1 lint=$2 format=$3 file lint_count=0 format_count=0
	local -a lint_files=() format_files=()
	git -C "$root" diff --quiet "$base" HEAD -- "apps/$app" packages/contracts && return 0
	# Prettier: an untracked config file in a folder changes how the folder's files format.
	refuse_uncommitted --untracked-files=all -- "apps/$app" packages/contracts .github/scripts || return 0
	while IFS= read -r -d '' file; do
		file=$(sed -E "s#^apps/$app/##; s#^packages/#../../packages/#" <<<"$file")
		! grep -qE "$lint" <<<"$file" || lint_files[lint_count++]=$file
		! grep -qE "$format" <<<"$file" || format_files[format_count++]=$file
	done < <(git -C "$root" diff -z --name-only --diff-filter=d "$base" HEAD -- "apps/$app" packages/contracts)
	# Bash: 3.2 under `set -u` treats an empty array as unset.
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
			# typescript-eslint: type-aware rules resolve imports, so generated code must exist first.
			if [[ $app == api ]]; then npm run --silent contracts:build || rc=1; else npm run --silent generate-routes || rc=1; fi
			npx --no-install eslint --max-warnings 0 "${lint_files[@]}" || rc=1
		fi
		exit $rc
	) || status=1
}
check web '^((src|test)/.*\.tsx?|public/browser-check\.js)$' '^(src|test)/.*\.(js|jsx|ts|tsx)$'
check api '^((src|test|eslint-rules)|\.\./\.\./packages/contracts/src)/.*\.ts$' '^((src|test)/.*\.ts|eslint-rules/.*\.(js|ts)|\.\./\.\./packages/contracts/(src/.*\.ts|[^/]*\.json))$'
check_repository() {
	local bin=$root/apps/web/node_modules/.bin file
	local -a markdown=()
	[[ -d $bin ]] || bin=$root/apps/api/node_modules/.bin
	[[ $base != "$(git -C "$root" rev-parse HEAD)" ]] || return 0
	refuse_uncommitted --untracked-files=no || return 0
	(
		cd "$root"
		rc=0
		node .github/scripts/check-docs.mjs || rc=1
		node .github/scripts/check-repo.mjs || rc=1
		node .github/scripts/check-suppressions.mjs || rc=1
		node .github/scripts/copy-lint.mjs apps/api/src/app/core/email/templates/*.hbs apps/api/src/app/core/email/templates/partials/*.hbs || rc=1
		if [[ -d $root/apps/web/node_modules ]]; then
			node .github/scripts/check-email-colours.mjs || rc=1
		else
			echo "check-changed: apps/web has no node_modules, so the email colours are left to CI" >&2
		fi
		if [[ -d $bin ]]; then
			node .github/scripts/check-comments.mjs || rc=1
			git diff --quiet "$base" HEAD -- .github/scripts || node --test .github/scripts/*.test.mjs || rc=1
			while IFS= read -r -d '' file; do markdown+=("$file"); done < <(git diff -z --name-only --diff-filter=d "$base" HEAD -- '*.md')
			# Bash: 3.2 under `set -u` treats an empty array as unset.
			((${#markdown[@]} == 0)) || "$bin/prettier" --check --no-config --embedded-language-formatting=off "${markdown[@]}" || rc=1
		else
			echo "check-changed: neither app has node_modules, so comments, the check scripts' tests and Markdown formatting are left to CI" >&2
		fi
		if command -v gitleaks >/dev/null; then
			# gitleaks: `--redact` keeps a found key out of the output.
			gitleaks git --redact --verbose --no-banner --config .gitleaks.toml --log-opts="$base..HEAD" . || rc=1
		else
			echo "check-changed: gitleaks is not installed, so the secret scan is left to CI" >&2
		fi
		exit $rc
	) || status=1
}
check_repository
((status == 0)) || echo "check-changed: fix the problems above before pushing (npm run format and npm run lint in the app fix most code)" >&2
exit $status
