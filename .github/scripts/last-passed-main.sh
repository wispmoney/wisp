#!/usr/bin/env bash
set -euo pipefail
repo=$1
gh api "repos/$repo/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1" \
    --jq '.workflow_runs[0].head_sha // empty'
