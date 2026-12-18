#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

BACKUP_DIR=${BACKUP_DIR:?BACKUP_DIR must be set}
LOG="$BACKUP_DIR/backup.log"
KEEP=${KEEP:-7}
[[ $KEEP =~ ^[1-9][0-9]*$ ]] || { printf 'ERROR: KEEP must be a positive integer\n' >&2; exit 1; }
UPLOAD=${UPLOAD:-false}
[[ $UPLOAD == true || $UPLOAD == false ]] || { printf 'ERROR: UPLOAD must be true or false\n' >&2; exit 1; }
if [[ $UPLOAD == true ]]; then
    [[ -n ${RESTIC_REPOSITORY:-} && -n ${RESTIC_PASSWORD:-} ]] ||
        { printf 'ERROR: UPLOAD=true needs RESTIC_REPOSITORY and RESTIC_PASSWORD\n' >&2; exit 1; }
fi
# Snapshots are grouped under this host name, so a rebuilt server continues the same history.
RESTIC_HOST=wisp-production
MIN_FREE_BYTES=$((1024 * 1024 * 1024))
CONTAINER="wisp-production-postgres-1"
DB_USER="wisp"
DB_NAME="wisp"
STAMP="$(date +%Y%m%d-%H%M%S)"
TARGET="$BACKUP_DIR/wisp-$STAMP.dump"
TEMP_FILE=''

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" | tee -a "$LOG"; }
fail() { log "FAIL $*"; exit 1; }
cleanup() {
    if [[ -n $TEMP_FILE && -e $TEMP_FILE ]]; then
        rm -f -- "$TEMP_FILE"
    fi
}
trap cleanup EXIT

[[ ! -L $BACKUP_DIR ]] || { printf 'ERROR: backup directory must not be a symlink\n' >&2; exit 1; }
mkdir -p -- "$BACKUP_DIR"
chmod 700 -- "$BACKUP_DIR"
touch -- "$LOG"
chmod 600 -- "$LOG"

free_bytes=$(df -B1 --output=avail -- "$BACKUP_DIR" | tail -n 1 | tr -d ' ')
[[ $free_bytes =~ ^[0-9]+$ ]] || fail 'could not determine free disk space'
if (( free_bytes < MIN_FREE_BYTES )); then
    fail "skipped: only ${free_bytes} bytes free for $BACKUP_DIR (need >= ${MIN_FREE_BYTES})"
fi

[[ ! -e $TARGET ]] || fail "timestamped backup already exists: $TARGET"
TEMP_FILE=$(mktemp "$BACKUP_DIR/.wisp-$STAMP.XXXXXX.tmp")

# pg_dump compresses the custom format.
if ! docker exec "$CONTAINER" pg_dump --format=custom -U "$DB_USER" "$DB_NAME" > "$TEMP_FILE"; then
    fail "pg_dump failed for database $DB_NAME"
fi
size=$(stat -c%s -- "$TEMP_FILE")
(( size >= 1000 )) || fail "suspiciously small archive ($size bytes)"

if ! docker exec -i "$CONTAINER" pg_restore --list < "$TEMP_FILE" >/dev/null; then
    fail 'custom-format archive validation failed'
fi

mv -T -- "$TEMP_FILE" "$TARGET"
TEMP_FILE=''
log "OK $TARGET ($size bytes)"

python3 - "$BACKUP_DIR" "$KEEP" "$LOG" <<'PY'
from datetime import datetime
from pathlib import Path
import re
import sys

backup_dir = Path(sys.argv[1])
keep = int(sys.argv[2])
log_path = Path(sys.argv[3])
archives = [
    path
    for path in backup_dir.iterdir()
    if re.fullmatch(r'wisp-\d{8}-\d{6}\.dump', path.name)
    and path.is_file()
    and not path.is_symlink()
]
archives.sort(key=lambda path: (path.stat().st_mtime_ns, path.name), reverse=True)
with log_path.open('a', encoding='utf-8') as log:
    stamp = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    for old in archives[keep:]:
        old.unlink()
        log.write(f'{stamp} PRUNED {old}\n')
PY

[[ $UPLOAD == true ]] || exit 0
if ! restic backup --retry-lock 15m --host "$RESTIC_HOST" --tag wisp-db \
    --stdin --stdin-filename wisp.dump <"$TARGET"; then
    fail "upload of $TARGET to the restic repository failed"
fi
log "UPLOADED $TARGET"
if ! restic forget --retry-lock 15m --host "$RESTIC_HOST" --tag wisp-db \
    --keep-within 7d --keep-within-weekly 30d --prune; then
    fail 'restic retention (forget --prune) failed'
fi
log 'RETENTION applied'
