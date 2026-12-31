#!/usr/bin/env bash
set -Eeuo pipefail

OWNER=${1:?usage: release-images.sh <owner>}
SCRIPTS=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")

for app in api web; do
    "$SCRIPTS/move-tag.sh" "$OWNER/$app" release main
done
if "$SCRIPTS/released-revision.sh" "$OWNER/site" main >/dev/null; then
    "$SCRIPTS/move-tag.sh" "$OWNER/site" release main
else
    echo "::warning::site:main can't be read, so site:release stays; the apps are released"
fi
