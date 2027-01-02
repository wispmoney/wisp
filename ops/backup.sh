#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

BACKUP_DIR=${BACKUP_DIR:?BACKUP_DIR must be set}
LOG="$BACKUP_DIR/backup.log"
KEEP=${KEEP:-7}
[[ $KEEP =~ ^[1-9][0-9]*$ ]] || { printf 'ERROR: KEEP must be a positive integer\n' >&2; exit 1; }
MAX_AGE_DAYS=${MAX_AGE_DAYS:-}
[[ -z $MAX_AGE_DAYS || $MAX_AGE_DAYS =~ ^[1-9][0-9]*$ ]] ||
    { printf 'ERROR: MAX_AGE_DAYS must be a positive integer\n' >&2; exit 1; }
DEPLOY_BACKUP_DIR=${DEPLOY_BACKUP_DIR:-}
[[ -z $DEPLOY_BACKUP_DIR || -n $MAX_AGE_DAYS ]] ||
    { printf 'ERROR: DEPLOY_BACKUP_DIR needs MAX_AGE_DAYS\n' >&2; exit 1; }
UPLOAD=${UPLOAD:-false}
[[ $UPLOAD == true || $UPLOAD == false ]] || { printf 'ERROR: UPLOAD must be true or false\n' >&2; exit 1; }
if [[ $UPLOAD == true ]]; then
    [[ -n ${RESTIC_REPOSITORY:-} && -n ${RESTIC_PASSWORD:-} ]] ||
        { printf 'ERROR: UPLOAD=true needs RESTIC_REPOSITORY and RESTIC_PASSWORD\n' >&2; exit 1; }
fi
# restic: groups snapshots and applies retention by host name.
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

# PostgreSQL: pg_dump compresses the custom format.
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

delete_status=0
python3 - "$BACKUP_DIR" "$TARGET" "$KEEP" "$MAX_AGE_DAYS" "$DEPLOY_BACKUP_DIR" <<'PY' | tee -a "$LOG" || delete_status=1
from datetime import datetime
from pathlib import Path
import re
import stat
import sys
import time

backup_dir, new_dump = Path(sys.argv[1]), Path(sys.argv[2])
keep = int(sys.argv[3])
max_age_days = sys.argv[4]
deploy_backup_dir = sys.argv[5]
TIMED = r'wisp-\d{8}-\d{6}\.dump'
TIMED_OR_MANUAL = rf'{TIMED}|wisp-pre-.+\.dump'
failed = False


def log(message):
    print(datetime.now().strftime('%Y-%m-%d %H:%M:%S'), message)


def fail(message):
    global failed
    failed = True
    log(f'FAIL {message}')


def dumps(directory, names):
    found = []
    for path in directory.iterdir():
        try:
            info = path.lstat()
        except FileNotFoundError:
            continue
        if path != new_dump and stat.S_ISREG(info.st_mode) and re.fullmatch(names, path.name, re.DOTALL):
            found.append((info.st_mtime, path))
    return sorted(found, reverse=True)


def delete(path, reason):
    try:
        path.unlink(missing_ok=True)
        log(f'DELETED {path} ({reason})')
    except OSError as error:
        fail(f'could not delete {path}: {error.strerror}')


def delete_expired(directory):
    oldest = time.time() - int(max_age_days) * 24 * 60 * 60
    for modified, path in dumps(directory, TIMED_OR_MANUAL):
        if modified < oldest:
            delete(path, f'older than {max_age_days} days')


for _, path in dumps(backup_dir, TIMED)[keep - 1:]:
    delete(path, f'only the newest {keep} are kept')
if max_age_days:
    delete_expired(backup_dir)
if deploy_backup_dir:
    try:
        if stat.S_ISLNK(Path(deploy_backup_dir).lstat().st_mode):
            fail(f'could not read {deploy_backup_dir}: it is a link')
        else:
            delete_expired(Path(deploy_backup_dir))
    except FileNotFoundError:
        pass
    except OSError as error:
        fail(f'could not read {deploy_backup_dir}: {error.strerror}')
sys.exit(failed)
PY

[[ $UPLOAD == true ]] || exit "$delete_status"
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
((delete_status == 0))
