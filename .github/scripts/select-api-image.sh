#!/usr/bin/env bash
# Loads or pulls the API image a web job runs against and names it in the job summary. Reads the `changes` and
# `api-image` outputs from the environment (API_BUILT, API_CHANGED, API_MAIN, API_IMAGE) and the archive a
# Dependabot or fork run passes instead of a published image; writes `image=<ref>` to GITHUB_OUTPUT.
set -euo pipefail
archive=$1
if [[ $API_BUILT != true ]]; then
	source='main'
elif [[ $API_CHANGED == true ]]; then
	source='this run'
else
	# shellcheck disable=SC2016 # the backticks are Markdown for the run summary
	source='this run, because `:main` was not shown to include the last API change in the base'
fi
if [[ $API_BUILT == true && -f $archive ]]; then
	docker load --input "$archive"
	image=$API_IMAGE
	source="$source (not published)"
else
	if [[ $API_BUILT == true ]]; then image=$API_IMAGE; else image=ghcr.io/wispmoney/api@$API_MAIN; fi
	docker pull "$image"
fi
revision=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")
echo "image=$image" >> "$GITHUB_OUTPUT"
echo "API image from $source: \`$image\` (revision \`$revision\`)" >> "$GITHUB_STEP_SUMMARY"
