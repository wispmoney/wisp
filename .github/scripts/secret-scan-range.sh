#!/usr/bin/env bash
set -euo pipefail
repo=$1
if ! base=$("$(dirname -- "$0")/last-passed-main.sh" "$repo"); then
    echo "Could not read the last main commit whose CI/CD run passed" >&2
    exit 1
fi
if [[ -n $base ]] && git merge-base --is-ancestor "$base" HEAD 2>/dev/null; then
    echo "$base..HEAD"
else
    echo HEAD
fi
