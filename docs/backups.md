# Backups and recovery

How production's off-site backups are set up and used. What runs and when is in [`ops/README.md`](../ops/README.md) (Backups, Restore drill). The examples use the synthetic Storage Box `u000000.your-storagebox.de`; the real one is in `/etc/wisp/backup.env` on the server.

## Setting up the repository

As the deploy user on a new server:

```bash
sudo apt install restic
ssh-keygen -t ed25519 -f ~/.ssh/wisp-backup -N ''
printf 'Host u000000.your-storagebox.de\n    User u000000\n    Port 23\n    IdentityFile ~/.ssh/wisp-backup\n' >>~/.ssh/config
ssh u000000.your-storagebox.de install-ssh-key <~/.ssh/wisp-backup.pub   # asks for the Storage Box password once
sudo install -m 600 -o "$USER" /dev/null /etc/wisp/backup.env
read -rsp 'restic password: ' pw && printf 'RESTIC_REPOSITORY=sftp:u000000.your-storagebox.de:wisp\nRESTIC_PASSWORD=%s\n' "$pw" >/etc/wisp/backup.env; unset pw
set -a; . /etc/wisp/backup.env; set +a
restic init                                  # once per repository; skip when rebuilding onto an existing one
sudo systemctl enable --now wisp-backup.timer wisp-restore-drill.timer
sudo systemctl start wisp-backup.service && restic snapshots
```

`journalctl -u wisp-backup.service -n 50` shows the last runs. To list the snapshots: `set -a; . /etc/wisp/backup.env; set +a; restic snapshots --host wisp-production`.

## Restoring by hand

To put production back to a snapshot, as the deploy user (`restic snapshots --host wisp-production` lists them; `latest` is the newest). If a release damaged the data, first find that release and the last healthy pair before it (Go back to an earlier release in [`ops/README.md`](../ops/README.md), step 1). Then pick the newest snapshot from before the harmful release was deployed, however many releases came after it. Run the commands one at a time and stop at the first error:

```bash
set -a; . /etc/wisp/backup.env; set +a
restic dump --host wisp-production --tag wisp-db <snapshot> /wisp.dump >~/backups/wisp/restore.dump
docker exec -i wisp-production-postgres-1 pg_restore --list <~/backups/wisp/restore.dump >/dev/null
sudo systemctl disable --now wisp-deploy-production.timer
systemctl is-active wisp-sync-pins.service wisp-deploy-production.service   # repeat until neither line says activating
docker stop wisp-production-web-1 wisp-production-api-1
docker exec wisp-production-postgres-1 pg_dump --format=custom -U wisp wisp >~/backups/wisp/wisp-pre-restore-"$(date +%Y%m%d-%H%M%S)".dump
docker exec -i wisp-production-postgres-1 pg_restore --clean --if-exists --create --no-owner --exit-on-error -U wisp -d postgres <~/backups/wisp/restore.dump
rm ~/backups/wisp/restore.dump
```

Then start the app in one of two ways.

**No release damaged the data.** Start the app again and turn the deploy timer back on. If production was already on an earlier release, skip the second command: until the fixed release is out, `:release` is still broken, and the timer would deploy it.

```bash
docker start wisp-production-api-1 wisp-production-web-1
sudo systemctl enable --now wisp-deploy-production.timer
```

**A release damaged the data.** Don't start the app again, even if a later release was running: it has the same fault, and a harmful migration would run again at start. Start the pair from before the harmful release in its place, and leave the timer off. If a migration did the damage, first check in a checkout that the pair's API doesn't have it. This must print nothing:

```bash
git ls-tree --name-only <API commit> apps/api/src/app/core/database/migrations/ | grep <migration name>
```

Then, on the server:

```bash
rm /var/lib/wisp-deploy/deployed.env
/usr/local/lib/wisp-deploy/deploy.sh production --api sha-<API commit> --web sha-<web commit>
```

- Don't skip the `rm`. Without that file, `ops/deploy.sh` starts both apps from scratch. If the file is there, an unhealthy pair is rolled back to the release that was running, and an API whose image is the same as that release's stays stopped.
- If the pair is unhealthy, run the second command again with the healthy pair before it. First read the migrations that API doesn't have, as in step 2 of Go back to an earlier release. The newest API commit is here the one on the last `deploying` line before the harmful release, because the restored database has no later migrations.
- Go on with step 5 of Go back to an earlier release. The fixed release must not contain the harmful migration as it was, because it would run again on the restored database.

About the restore:

- After a harmful release, the server's own dump from its deploy loses the least: the one in `/var/lib/wisp-deploy/pre-deploy-backups` whose name has the time of that release's `deploying` line, or just after. Copy it to `~/backups/wisp/restore.dump` instead of running the first two commands. Only the three newest are kept, for at most 30 days. If it is gone, use the snapshot: the dumps from later deploys already hold the damage.
- Disable the timer, don't only stop it: a stopped timer starts again when the server restarts, and a deploy would then start the app in the middle of the restore.
- A deploy that had already started goes on after the timer is disabled, and it waits for `wisp-sync-pins.service` first, so check both. `inactive` and `failed` mean a unit has ended. `is-active` then exits with an error status, which is expected here.
- `--clean --create` drops the whole database and creates it again from the dump, so tables that migrations added since the snapshot go too. The dump holds the extensions and `wisp_readonly`'s grants. The role itself stays on the server.
- If `pg_restore` says that other users are accessing the database, it has changed nothing. Wait for a running backup to end or close the open session, then run it again.
- To undo the restore, or if it stops partway, run the same `pg_restore` command on the `wisp-pre-restore-*.dump` while the app is stopped.

Everything written after the snapshot is lost; the `wisp-pre-restore-*.dump` holds it until the regular backup deletes that file after 30 days.

## Dumps on the server

The privacy notice promises that backups are gone within 45 days, and the Storage Box's own snapshots already add about 10 to restic's 30. So each run of `wisp-backup.service` also deletes dumps older than 30 days on the server, from `~/backups/wisp` and `/var/lib/wisp-deploy/pre-deploy-backups`, even when nothing is deployed.

- It deletes only files named `wisp-<date>-<time>.dump` or `wisp-pre-*.dump`. Name a dump made by hand `wisp-pre-<reason>.dump`, with only letters, digits, dots, dashes and underscores. Delete any other copy, such as a `restore.dump`, yourself.
- It deletes nothing until its own new dump has passed its check.
- A dump it can't delete doesn't stop the upload, but the run then fails and sends the failure email.

## Rebuilding the server from Helsinki

When the server is lost, a new one is rebuilt from the newest snapshot, losing at most the 6 hours since it:

1. Create a new server of the same type and bring it to the production baseline with `ops/wizard.sh setup` up to its DNS records stage ([`new-host.md`](new-host.md)).
2. Put back the owner's off-server copies: `/etc/wisp/production.env`, the banking key at `ENABLE_BANKING_PRIVATE_KEY_HOST_PATH` (ownership and mode as in Container privileges in `ops/README.md`) and the restic password. Set up the Storage Box key and `/etc/wisp/backup.env` as in Setting up the repository, without `restic init` and without enabling the timers yet, and the release token: `sudo install -m 600 -o "$USER" /dev/null /etc/wisp/release-trigger.env`, then `read -rsp 'token: ' t && printf 'RELEASE_TRIGGER_TOKEN=%s\n' "$t" >/etc/wisp/release-trigger.env; unset t` (Production in `ops/README.md`).
3. From a clean `main` checkout, `sudo ops/install.sh production`.
4. Start PostgreSQL alone, create the read-only role (Read-only database access in `ops/README.md`; the dump's grants name it), and restore the newest snapshot into it. If a release damaged the data and it hasn't been restored since, use the newest snapshot from before that release instead of `latest`:

   ```bash
   compose() { WISP_API_IMAGE=unused WISP_WEB_IMAGE=unused docker compose -p wisp-production -f /etc/wisp/compose/production.compose.yml --env-file /etc/wisp/production.env "$@"; }
   compose up -d --wait postgres
   docker exec -i wisp-production-postgres-1 psql -U wisp -d wisp -v ON_ERROR_STOP=1 <<'SQL'
   CREATE ROLE wisp_readonly LOGIN;
   ALTER ROLE wisp_readonly SET default_transaction_read_only = on;
   ALTER ROLE wisp_readonly SET statement_timeout = '30s';
   GRANT CONNECT ON DATABASE wisp TO wisp_readonly;
   GRANT USAGE ON SCHEMA public TO wisp_readonly;
   GRANT SELECT ON ALL TABLES IN SCHEMA public TO wisp_readonly;
   ALTER DEFAULT PRIVILEGES FOR ROLE wisp IN SCHEMA public GRANT SELECT ON TABLES TO wisp_readonly;
   SQL
   mkdir -p ~/backups/wisp
   set -a; . /etc/wisp/backup.env; set +a
   restic dump --host wisp-production --tag wisp-db latest /wisp.dump >~/backups/wisp/restore.dump
   docker exec -i wisp-production-postgres-1 pg_restore --no-owner --exit-on-error -U wisp -d wisp <~/backups/wisp/restore.dump
   rm ~/backups/wisp/restore.dump
   ```

5. Start the app on the `:release` images, then hand it to the deploy timer. If production was on an earlier release when the server was lost, or a release damaged the data, `:release` is still broken until the fixed release is out. Use the `:sha-<commit>` tags of the last healthy pair before the harmful release in its place, with the commits noted off the server (Go back to an earlier release in `ops/README.md`, step 1), and leave `wisp-deploy-production.timer` out of the last command until the fixed release is out.

   ```bash
   sudo mkdir -p /var/lib/wisp-deploy && sudo chown "$USER" /var/lib/wisp-deploy
   docker pull ghcr.io/wispmoney/api:release && docker pull ghcr.io/wispmoney/web:release
   printf 'WISP_API_IMAGE=%s\nWISP_WEB_IMAGE=%s\n' "$(docker image inspect --format '{{index .RepoDigests 0}}' ghcr.io/wispmoney/api:release)" \
       "$(docker image inspect --format '{{index .RepoDigests 0}}' ghcr.io/wispmoney/web:release)" >/var/lib/wisp-deploy/deployed.env
   docker compose -p wisp-production -f /etc/wisp/compose/production.compose.yml --env-file /etc/wisp/production.env --env-file /var/lib/wisp-deploy/deployed.env up -d --wait
   sudo systemctl enable --now wisp-api-egress wisp-deploy-production.timer wisp-release-trigger.timer wisp-backup.timer wisp-restore-drill.timer
   ```

6. Point the app's DNS records at the new server, check that you can log in, and run the drill once: `sudo systemctl start wisp-restore-drill.service`.
