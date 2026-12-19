#!/usr/bin/env bash
# OpenSSH: a `command=` in authorized_keys runs in place of whatever command the client asks for.
set -Eeuo pipefail

OUTBOX=${OUTBOX:-/var/lib/wisp-staging-copy}
shopt -s nullglob
copies=("$OUTBOX"/wisp-staging-copy-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9].dump.gpg)
((${#copies[@]})) || { echo "staging-copy-serve: no copy in $OUTBOX" >&2; exit 1; }
newest=${copies[-1]}
[[ -f $newest && ! -L $newest && -s $newest ]] || { echo "staging-copy-serve: $newest is not a non-empty regular file" >&2; exit 1; }
echo "staging-copy-serve: sending $(basename "$newest")" >&2
exec cat -- "$newest"
