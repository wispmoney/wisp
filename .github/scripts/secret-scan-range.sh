#!/usr/bin/env bash
set -euo pipefail
base=${1:-}
if [[ -n $base ]] && git merge-base --is-ancestor "$base" HEAD 2>/dev/null; then
    echo "$base..HEAD"
else
    echo HEAD
fi
