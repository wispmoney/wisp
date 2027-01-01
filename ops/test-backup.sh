#!/usr/bin/env bash
# shellcheck source-path=SCRIPTDIR
set -Eeuo pipefail

# shellcheck source=test-helpers.sh
source "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/test-helpers.sh"

fill_sandbox() {
    mkdir -p "$SB/ops/targets" "$SB/backups" "$SB/fake/live" "$SB/fake/drill" "$SB/tmp"
    cp -- "$OPS_DIR/backup.sh" "$OPS_DIR/restore-drill.sh" "$OPS_DIR/failure-email.sh" "$SB/ops/"
    echo 120 >"$SB/fake/live/public.users"
    echo 48210 >"$SB/fake/live/public.transactions"
    echo 7 >"$SB/fake/live/public.bank_connections"
    write_stubs
}

write_stubs() {
    cat >"$SB/bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
event() { echo "$*" >>"$FAKE/../events.log"; }
live_dump() {
    local table
    for table in "$FAKE"/live/*; do echo "$(basename "$table") $(cat "$table")"; done
    head -c 2000 /dev/zero | tr '\0' '#'
    echo
}
psql_answer() {
    local db=$1 query=${*: -1} table
    if [[ $query == *pg_tables* ]]; then
        for table in "$db"/*; do [[ -e $table ]] && basename "$table"; done
        return 0
    fi
    table=$(sed -nE 's/.*count\(\*\) from ([A-Za-z0-9_.]+).*/\1/p' <<<"$query")
    [[ -f $db/$table ]] || { echo "ERROR:  relation \"$table\" does not exist" >&2; return 1; }
    [[ ! -e $FAKE/unanswered-$table ]] || { echo "ERROR:  could not read block in $table" >&2; return 1; }
    cat "$db/$table"
}
case $1 in
    exec)
        shift
        [[ $1 == -i ]] && shift
        container=$1 tool=$2
        shift 2
        case $container:$tool in
            wisp-production-postgres-1:pg_dump)
                event "pg_dump $*"
                [[ ! -e $FAKE/dump-fails ]] || { echo 'pg_dump: connection refused' >&2; exit 1; }
                live_dump
                ;;
            wisp-production-postgres-1:pg_restore)
                cat >/dev/null
                [[ ! -e $FAKE/check-fails ]] || { echo 'pg_restore: input file is not a valid archive' >&2; exit 1; }
                ;;
            wisp-production-postgres-1:psql) psql_answer "$FAKE/live" "$@" ;;
            wisp-restore-drill:pg_isready) [[ -e $FAKE/drill-started ]] ;;
            wisp-restore-drill:pg_restore)
                event "drill pg_restore $*"
                while read -r table count; do
                    [[ $table == \#* ]] && continue
                    [[ $count =~ ^[0-9]+$ ]] || { echo 'pg_restore: input file is not a valid archive' >&2; exit 1; }
                    echo "$count" >"$FAKE/drill/$table"
                done
                ;;
            wisp-restore-drill:psql) psql_answer "$FAKE/drill" "$@" ;;
            *) echo "unexpected docker exec $container $tool" >&2; exit 1 ;;
        esac
        ;;
    inspect)
        [[ $4 == wisp-production-postgres-1 ]] || exit 1
        echo 'postgres:17.11@sha256:1111111111111111111111111111111111111111111111111111111111111111'
        ;;
    run)
        event "run ${*:2}"
        touch "$FAKE/drill-started"
        echo 0123456789ab
        ;;
    rm)
        event "rm ${*:2}"
        ;;
    compose)
        [[ " $* " == *' config --format json api '* ]] || { echo "unexpected docker $*" >&2; exit 1; }
        cat "$FAKE/api-config.json"
        ;;
    *) echo "unexpected docker $*" >&2; exit 1 ;;
esac
EOF
    cat >"$SB/bin/restic" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
sub=''
for arg; do [[ $arg == -* ]] || { sub=$arg; break; }; done
echo "restic $* repo=${RESTIC_REPOSITORY:-} password=${RESTIC_PASSWORD:+set}" >>"$FAKE/../events.log"
[[ ! -e $FAKE/restic-$sub-fails ]] || { echo "Fatal: unable to open repository at $RESTIC_REPOSITORY" >&2; exit 1; }
case $sub in
    backup) cat >"$FAKE/uploaded.dump" ;;
    forget) ;;
    dump)
        [[ -e $FAKE/uploaded.dump ]] || { echo 'Fatal: no snapshot found' >&2; exit 1; }
        cat "$FAKE/uploaded.dump"
        ;;
    *) exit 1 ;;
esac
EOF
    cat >"$SB/bin/df" <<'EOF'
#!/usr/bin/env bash
printf 'Avail\n%s\n' 50000000000
EOF
    cat >"$SB/bin/sleep" <<'EOF'
#!/usr/bin/env bash
EOF
    cat >"$SB/bin/journalctl" <<'EOF'
#!/usr/bin/env bash
echo "journalctl $*" >>"$FAKE/../events.log"
lines=10
while (($#)); do
    [[ $1 == -n ]] && lines=$2
    shift
done
{
    seq -f 'backup.sh[812]: earlier line %g' 50
    echo 'backup.sh[812]: 2026-01-02 06:30:01 FAIL pg_dump failed for database wisp'
} | tail -n "$lines"
EOF
}

run() {
    local script=$1
    shift
    # shellcheck disable=SC2086 # EXTRA_ENV holds extra NAME=value words
    run_sandboxed TMPDIR="$SB/tmp" BACKUP_DIR="$SB/backups" KEEP=4 UPLOAD=true \
        RESTIC_REPOSITORY=sftp:u000000@u000000.your-storagebox.de:wisp RESTIC_PASSWORD=synthetic-test-password \
        DRILL_ROW_TOLERANCE_PERCENT=10 DRILL_ROW_TOLERANCE_ROWS=100 \
        ${EXTRA_ENV:-} bash "$SB/ops/$script" "$@"
}

expect_event() { grep -qF -- "$1" "$SB/run.log" || fail "no event: $1"; }
local_dumps() { find "$SB/backups" -name 'wisp-*.dump' | wc -l; }
run_regular_backup() {
    EXTRA_ENV="MAX_AGE_DAYS=30 DEPLOY_BACKUP_DIR=$SB/deploy-backups" run backup.sh
}
dump_aged() {
    mkdir -p "$(dirname "$2")"
    echo dump >"$2"
    touch -d "$1 days ago" "$2"
}
expect_kept() { [[ -e $1 || -L $1 ]] || fail "deleted: $1"; }
expect_deleted() {
    [[ ! -e $1 && ! -L $1 ]] || fail "kept: $1"
    expect_output "DELETED $1"
    grep -qF "DELETED $1" "$SB/backups/backup.log" || fail "not in the log: $1"
}

test_backup_uploads_the_dump_and_applies_retention() {
    run backup.sh
    expect_status 0
    expect_event 'restic backup'
    expect_event 'repo=sftp:u000000@u000000.your-storagebox.de:wisp password=set'
    expect_event '--stdin --stdin-filename wisp.dump'
    cmp -s "$SB/fake/uploaded.dump" "$(find "$SB/backups" -name 'wisp-*.dump')" ||
        fail 'the uploaded snapshot is not the local dump'
    expect_event 'restic forget'
    expect_event '--keep-within 7d --keep-within-weekly 30d --prune'
    [[ $(grep -c '^restic ' "$SB/run.log") == 2 ]] || fail 'expected one upload and one forget'
}

test_pre_deploy_backup_keeps_the_newest_dumps_and_uploads_none() {
    local days
    for days in 1 2 40; do dump_aged "$days" "$SB/backups/wisp-2026010$((days % 7))-063000.dump"; done
    EXTRA_ENV="UPLOAD=false KEEP=2" run backup.sh
    expect_status 0
    expect_kept "$SB/backups/wisp-20260101-063000.dump"
    expect_deleted "$SB/backups/wisp-20260102-063000.dump"
    expect_deleted "$SB/backups/wisp-20260105-063000.dump"
    [[ $(local_dumps) == 2 ]] || fail 'the new dump is missing'
    expect_no_event '^restic'
}

test_failed_dump_exits_with_an_error_and_uploads_or_deletes_nothing() {
    dump_aged 31 "$SB/deploy-backups/wisp-20260101-063000.dump"
    touch "$SB/fake/dump-fails"
    run_regular_backup
    expect_status 1
    expect_output 'FAIL pg_dump failed'
    expect_no_event '^restic'
    [[ $(local_dumps) == 0 ]] || fail 'a failed dump left an archive'
    expect_kept "$SB/deploy-backups/wisp-20260101-063000.dump"
}

test_regular_backup_deletes_dumps_older_than_30_days_in_both_folders() {
    local dir name
    local other_files=(restore.dump notes.txt wisp-20260101-063000.dump.bak other-wisp-pre-restore.dump
        older/wisp-20260101-063000.dump)
    dump_aged 31 "$SB/elsewhere.dump"
    for dir in "$SB/backups" "$SB/deploy-backups"; do
        dump_aged 31 "$dir/wisp-20260101-063000.dump"
        dump_aged 29 "$dir/wisp-20260103-063000.dump"
        dump_aged 31 "$dir/wisp-pre-restore-20260101-070000.dump"
        dump_aged 31 "$dir/wisp-pre-release 2026-01-01T07:00:00.dump"
        dump_aged 31 "$dir/"$'wisp-pre-two\nlines.dump'
        dump_aged 31 "$dir/wisp-pre-two"
        dump_aged 29 "$dir/wisp-pre-restore-20260103-070000.dump"
        for name in "${other_files[@]}"; do
            dump_aged 31 "$dir/$name"
        done
        mkdir "$dir/wisp-pre-folder.dump"
        touch -d '31 days ago' "$dir/wisp-pre-folder.dump"
        ln -s "$SB/elsewhere.dump" "$dir/wisp-20260101-080000.dump"
        touch -h -d '31 days ago' "$dir/wisp-20260101-080000.dump"
    done
    run_regular_backup
    expect_status 0
    for dir in "$SB/backups" "$SB/deploy-backups"; do
        expect_deleted "$dir/wisp-20260101-063000.dump"
        expect_deleted "$dir/wisp-pre-restore-20260101-070000.dump"
        expect_deleted "$dir/wisp-pre-release 2026-01-01T07:00:00.dump"
        expect_deleted "$dir/"$'wisp-pre-two\nlines.dump'
        expect_kept "$dir/wisp-pre-two"
        for name in "${other_files[@]}" wisp-20260103-063000.dump wisp-pre-restore-20260103-070000.dump \
            wisp-pre-folder.dump wisp-20260101-080000.dump; do
            expect_kept "$dir/$name"
        done
    done
    expect_kept "$SB/elsewhere.dump"
}

test_regular_backup_passes_before_a_deploy_has_made_its_folder() {
    run_regular_backup
    expect_status 0
    expect_event 'restic forget'
}

test_dump_that_fails_its_check_deletes_no_old_dumps() {
    dump_aged 31 "$SB/backups/wisp-pre-restore-20260101-070000.dump"
    dump_aged 31 "$SB/deploy-backups/wisp-20260101-063000.dump"
    touch "$SB/fake/check-fails"
    run_regular_backup
    expect_status 1
    expect_kept "$SB/backups/wisp-pre-restore-20260101-070000.dump"
    expect_kept "$SB/deploy-backups/wisp-20260101-063000.dump"
}

test_undeletable_old_dump_fails_the_run_after_the_upload() {
    trap 'chmod 700 "$SB/deploy-backups"' EXIT
    dump_aged 31 "$SB/deploy-backups/wisp-20260101-063000.dump"
    dump_aged 31 "$SB/backups/wisp-pre-restore-20260101-070000.dump"
    chmod 500 "$SB/deploy-backups"
    run_regular_backup
    expect_status 1
    expect_output "FAIL could not delete $SB/deploy-backups/wisp-20260101-063000.dump"
    expect_deleted "$SB/backups/wisp-pre-restore-20260101-070000.dump"
    expect_event 'restic backup'
    expect_event 'restic forget'
}

test_regular_backup_deletes_nothing_through_a_linked_deploy_folder() {
    dump_aged 31 "$SB/elsewhere/wisp-20260101-063000.dump"
    ln -s "$SB/elsewhere" "$SB/deploy-backups"
    run_regular_backup
    expect_status 1
    expect_output "FAIL could not read $SB/deploy-backups"
    expect_kept "$SB/elsewhere/wisp-20260101-063000.dump"
}

test_regular_backup_fails_when_it_cannot_look_for_the_deploy_folder() {
    trap 'chmod 700 "$SB/closed"' EXIT
    dump_aged 31 "$SB/closed/deploy-backups/wisp-20260101-063000.dump"
    chmod 000 "$SB/closed"
    EXTRA_ENV="MAX_AGE_DAYS=30 DEPLOY_BACKUP_DIR=$SB/closed/deploy-backups" run backup.sh
    expect_status 1
    expect_output "FAIL could not read $SB/closed/deploy-backups"
    expect_event 'restic forget'
}

test_backup_unit_clears_the_folder_deploys_back_up_into() {
    local unit=$OPS_DIR/systemd/wisp-backup.service dir
    dir=$(sed -nE 's/^BEFORE_DATA_CHANGE="BACKUP_DIR=([^ ]+) .*/\1/p' "$OPS_DIR/targets/production.env")
    [[ -n $dir ]] || fail 'the production target names no backup folder'
    grep -qxF "Environment=DEPLOY_BACKUP_DIR=$dir" "$unit" || fail "the backup unit does not clear $dir"
    grep -qxF 'Environment=MAX_AGE_DAYS=30' "$unit" || fail 'the backup unit sets no 30-day limit'
}

test_failed_upload_exits_with_an_error_and_keeps_the_local_dump() {
    touch "$SB/fake/restic-backup-fails"
    run backup.sh
    expect_status 1
    expect_output 'FAIL upload of'
    expect_no_event '^restic forget'
    [[ $(local_dumps) == 1 ]] || fail 'the local dump is gone after a failed upload'
}

test_failed_retention_exits_with_an_error() {
    touch "$SB/fake/restic-forget-fails"
    run backup.sh
    expect_status 1
    expect_output 'FAIL restic retention'
}

test_drill_passes_on_a_good_snapshot_and_removes_its_database() {
    run backup.sh
    expect_status 0
    echo 48260 >"$SB/fake/live/public.transactions"
    run restore-drill.sh
    expect_status 0
    expect_event 'restic dump --retry-lock 15m --host wisp-production --tag wisp-db latest /wisp.dump'
    expect_event 'run -d --name wisp-restore-drill --network none'
    expect_event 'drill pg_restore'
    expect_event 'rm -f -v wisp-restore-drill'
    expect_output 'public.transactions: 48210 restored, 48260 live'
    expect_output 'restore drill passed: 3 tables'
    [[ -z $(find "$SB/tmp" -mindepth 1) ]] || fail 'the restored dump was left behind'
}

test_drill_fails_on_an_unreadable_snapshot() {
    run backup.sh
    touch "$SB/fake/restic-dump-fails"
    run restore-drill.sh
    expect_status 1
    expect_output 'could not read the newest snapshot'
    expect_no_event '^run '

    rm "$SB/fake/restic-dump-fails"
    echo 'not an archive' >"$SB/fake/uploaded.dump"
    run restore-drill.sh
    expect_status 1
    expect_output 'the snapshot did not restore'
    expect_event 'rm -f -v wisp-restore-drill'
}

test_drill_fails_on_a_missing_table() {
    run backup.sh
    echo 12 >"$SB/fake/live/public.categories"
    run restore-drill.sh
    expect_status 1
    expect_output 'public.categories: missing from the restored database'
    expect_event 'rm -f -v wisp-restore-drill'
}

test_drill_fails_on_a_table_that_does_not_answer() {
    run backup.sh
    touch "$SB/fake/unanswered-public.users"
    run restore-drill.sh
    expect_status 1
    expect_output 'public.users: does not answer'
}

test_drill_fails_when_row_counts_are_far_from_live() {
    run backup.sh
    echo 90000 >"$SB/fake/live/public.transactions"
    run restore-drill.sh
    expect_status 1
    expect_output 'public.transactions: 48210 restored, 90000 live'
    expect_output 'restore drill FAILED'
}

start_smtp() {
    mkdir -p "$SB/fake/mail"
    python3 - "$SB/fake/mail" "$SB/fake/smtp-port" <<'PY' &
import socketserver, sys
from pathlib import Path

mail_dir, port_file = Path(sys.argv[1]), Path(sys.argv[2])

class Session(socketserver.StreamRequestHandler):
    def handle(self):
        def say(line):
            self.wfile.write((line + '\r\n').encode())
        say('220 smtp.example.test')
        envelope = []
        while line := self.rfile.readline().decode():
            verb = line.strip().split(' ', 1)[0].upper()
            if verb in ('EHLO', 'HELO'):
                say('250 smtp.example.test')
            elif verb in ('MAIL', 'RCPT'):
                envelope.append(line.strip())
                say('250 ok')
            elif verb == 'DATA':
                say('354 go ahead')
                body = []
                while (data := self.rfile.readline().decode()) not in ('.\r\n', ''):
                    body.append(data)
                count = len(list(mail_dir.iterdir()))
                (mail_dir / f'{count + 1}.eml').write_text('\n'.join(envelope) + '\n\n' + ''.join(body))
                envelope = []
                say('250 queued')
            elif verb == 'QUIT':
                say('221 bye')
                return
            else:
                say('502 not implemented')

with socketserver.TCPServer(('127.0.0.1', 0), Session) as server:
    port_file.write_text(str(server.server_address[1]))
    server.serve_forever()
PY
    SMTP_PID=$!
    trap 'kill "$SMTP_PID" 2>/dev/null || true' EXIT
    for _ in $(seq 50); do
        [[ -s $SB/fake/smtp-port ]] && break
        command sleep 0.1
    done
    [[ -s $SB/fake/smtp-port ]] || fail 'the fake SMTP server did not start'
    cat >"$SB/fake/api-config.json" <<EOF
{"services": {"api": {"environment": {
  "EMAIL_HOST": "127.0.0.1", "EMAIL_PORT": "$(cat "$SB/fake/smtp-port")", "EMAIL_SECURE": "false",
  "EMAIL_REQUIRE_TLS": "false", "EMAIL_FROM": "Wisp <alerts@example.com>",
  "OPERATOR_ALERT_EMAIL": "operator@example.com", "DB_PASSWORD": "unrelated"}}}}
EOF
    cat >"$SB/ops/targets/production.env" <<EOF
# shellcheck shell=bash disable=SC2034
COMPOSE_PROJECT=wisp-test
COMPOSE_FILE=$SB/production.compose.yml
ENV_FILE=$SB/production.env
EOF
}

test_failed_unit_emails_the_operator_once() {
    start_smtp
    run failure-email.sh wisp-backup.service
    expect_status 0
    expect_event 'journalctl -u wisp-backup.service'
    [[ $(find "$SB/fake/mail" -name '*.eml' | wc -l) == 1 ]] || fail 'expected exactly one email'
    local mail=$SB/fake/mail/1.eml
    grep -qi '^RCPT TO:<operator@example.com>' "$mail" || fail 'not sent to the operator address'
    grep -qi '^MAIL FROM:<alerts@example.com>' "$mail" || fail 'not sent from the app sender'
    grep -q '^Subject: .*wisp-backup.service failed' "$mail" || fail 'subject does not name the unit'
    grep -qF 'FAIL pg_dump failed for database wisp' "$mail" || fail 'body lacks the unit log'
}

test_every_server_unit_sends_a_failure_email() {
    local unit missing=''
    for unit in "$OPS_DIR"/systemd/wisp-*.service; do
        [[ $unit == */wisp-failure-email@.service ]] && continue
        [[ $unit == */wisp-staging-docker.service ]] && continue
        grep -qx 'OnFailure=wisp-failure-email@%n.service' "$unit" || missing+=" $(basename "$unit")"
    done
    [[ -z $missing ]] || fail "units without the failure email:$missing"
}

run_tests backup
