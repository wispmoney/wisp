# Wisp operations

How Wisp's servers are run. The first four sections are for when something needs doing now. The rest describes each part of production and staging.

CI builds an image of each app a commit changes and publishes `ghcr.io/wispmoney/{api,web}` tags for same-repo PRs and `main` (`docs/ci-and-images.md`). `ops/deploy.sh` deploys those images to production and staging.

## What is running

On the production server, as the deploy user:

```bash
journalctl -u wisp-deploy-production.service -n 50    # what the last deploys did, with each app's commit
cat /var/lib/wisp-deploy/deployed.env                 # the images deployed now
docker ps                                             # the containers and their health
curl -fsS http://127.0.0.1:8080/api/health            # the API, through the web container
```

## Deploy

Production deploys itself. `:release` moves to the newest green `main` every night, and `wisp-deploy-production.timer` deploys it within minutes. To release `main` at once, run the `Release` workflow: Actions → Release → Run workflow on `main`, or `gh workflow run release.yml --ref main`.

If the new images fail their health checks, `deploy.sh` puts the previous ones back. It never rolls back database migrations. If the failed release dropped something the previous API reads, the site then reports healthy while nobody can log in: see step 2 of the next section at once.

Deploying staging is under Staging below.

## Go back to an earlier release

Use this when a release started healthy but is broken. The app is briefly down while its containers restart.

The database is not rolled back, so nothing people saved is lost. But the older API fails wherever a newer migration dropped or renamed something it reads, and the health checks may not notice, so don't skip step 2.

1. On the production server, as the deploy user, list the deploys and the two commits running now (API, then web):

   ```bash
   journalctl -u wisp-deploy-production.service | grep -E 'deploying API|deployed and healthy|rolled back'
   docker inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' wisp-production-api-1 wisp-production-web-1
   ```

   Each `deploying` line names a release's API and web commits. Find the release that caused the problem. It may be older than the running one, or one that was rolled back, because its migrations stay. Pick the last `deployed and healthy` pair before it, and note both commits off the server, in case it has to be rebuilt.

2. Check that going back helps:

   - If that release damaged the data, stop here and follow Restoring by hand in [`docs/backups.md`](../docs/backups.md). It starts the pair you picked on a restored database.
   - Read in a checkout every migration that ran after the pair you picked, also when that pair is already running. The newest API commit is on the last `deploying` line, even if that release was rolled back.

     ```bash
     git fetch
     git log -p --oneline <picked API commit>..<newest API commit> -- apps/api/src/app/core/database/migrations/
     ```

   - If `DropAccountNames20261230100000` is in that list, the older API needs its column back. It comes back blank: the names it held are only in dumps from before that release. If the pair you picked is already running, run this now, then log in to prove it worked: "healthy" doesn't. Otherwise do step 3 first and run this before step 4. Without the `DELETE`, the fixed release leaves the column in place.

     ```bash
     docker exec -i wisp-production-postgres-1 psql -U wisp -d wisp -v ON_ERROR_STOP=1 <<'SQL'
     BEGIN;
     ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "name" varchar(255) NOT NULL DEFAULT '';
     DELETE FROM "migrations" WHERE "name" = 'DropAccountNames20261230100000';
     COMMIT;
     SQL
     ```

   - If any other migration in the list drops, renames or changes the meaning of something the older API uses, don't go back. Go to step 6.
   - If the pair you picked is the one running, there is nothing to deploy. Go to step 6.

3. Turn the deploy timer off. While it is on, it deploys `:release` again within minutes. Stopping it isn't enough, because a stopped timer starts again when the server restarts.

   ```bash
   sudo systemctl disable --now wisp-deploy-production.timer
   systemctl is-active wisp-sync-pins.service wisp-deploy-production.service
   ```

   A deploy run that had already started goes on, and could deploy `:release` again after step 4. Repeat the second command until neither line says `activating`.

4. Deploy the pair you picked, each app with its own full commit id. An app you leave out gets `:release`.

   ```bash
   /usr/local/lib/wisp-deploy/deploy.sh production --api sha-<API commit> --web sha-<web commit>
   ```

   When the API's image changes, this backs up the database first. If the older images are unhealthy, it puts the running ones back. Exit code 75 means another deploy is still running: try again when it ends.

5. Open the app and check the part that was broken.
6. Fix or revert the change on `main`, with a new migration if it needs one, and run the `Release` workflow (Deploy above). When it has finished, make sure the timer is on. It deploys whatever `:release` is by then.

   ```bash
   sudo systemctl enable --now wisp-deploy-production.timer
   ```

Until the timer is back on, nothing else is deployed, updates of the pinned images included. The nightly staging copy can fail in that time (`docs/staging-feed.md`, The filter).

`:release` itself can't be moved back, because `.github/scripts/move-tag.sh` only moves it forward. Images are kept for at least 30 days (`ops/ghcr-retention.sh`), so an older release may be gone.

## Restore the database

A restore replaces the whole database, so everything written since the backup is lost. The steps are in [`docs/backups.md`](../docs/backups.md): Restoring by hand, or Rebuilding the server from Helsinki when the server itself is gone. If a release damaged the data, Restoring by hand also starts the last good release before it; don't go back separately first.

Besides the off-site backups, the server keeps the three newest dumps taken before API deploys, in `/var/lib/wisp-deploy/pre-deploy-backups`. A few releases later, the one you need may be gone.

## What gets installed

`ops/install.sh production` and `ops/install.sh staging` copy what each machine runs from this repository; the script names every file. It doesn't do these, which are done by hand:

- Env files, keys and tokens: New host below and [`docs/staging-feed.md`](../docs/staging-feed.md) for production, [`staging/README.md`](staging/README.md) (Setting up) for staging.
- `wisp-staging-docker.service`, which belongs on the staging machine (Setting up there).
- Enabling production's timers and services on a new server.

## Production

The production host uses wisp names: Compose project `wisp-production`, database and database user `wisp`, units `wisp-*`, deploy tooling in `/usr/local/lib/wisp-deploy`, state in `/var/lib/wisp-deploy`, Compose files and secrets in `/etc/wisp`. Never run `sudo ops/install.sh production` on a host whose stack runs under another Compose project: the next deploy would start an empty stack beside the existing volumes.

Before any API image change, a deploy takes a validated database backup into `/var/lib/wisp-deploy/pre-deploy-backups` (`ops/targets/production.env`); a failed backup cancels the deploy. Images that fail to deploy are skipped until `:release` moves. Each unit's `TimeoutStartSec` covers its script's worst case: a deploy's pulls, backup and a failed rollout with its rollback (about 13 minutes of health waits, four times `WAIT_TIMEOUT` in `deploy.sh`), and about 140 seconds for `sync-pins.sh`.

`wisp-release-trigger.timer` starts the `Release` workflow on `main` nightly, as GitHub's own schedule is best-effort; the next deploy picks up the new `:release`. Its token, `RELEASE_TRIGGER_TOKEN` in `/etc/wisp/release-trigger.env`, can only start this repository's workflows; a refused request (an expired token) fails the unit and sends the failure email.

PostgreSQL, Redis, Caddy, Mailpit and Tailscale (staging) are pinned by `tag@digest` in the Compose files, and Dependabot proposes weekly bumps (no PostgreSQL or Redis majors). Before every deploy run, `wisp-sync-pins.service` (root, `sync-pins.sh`) copies a merged bump from `main` into the installed Compose file when every changed line is a forward move of a pin within its major version and variant, to the digest Docker Hub serves; anything else needs `sudo ops/install.sh production`. Its `PIN` pattern decides what this root-run script copies, so its character ranges stay ASCII. The deploy run then recreates the services whose pin changed, taking the same backup first when PostgreSQL changes. No automatic rollback; after a failed pin update, deploys stop until a pin changes or the state directory's `failed-pins-*` file is removed.

After changing anything else in `ops/`, install from a clean `main` checkout:

```bash
git fetch && git checkout --detach origin/main
sudo ops/install.sh production
```

To see whether the server runs what a checkout holds, run `sudo ops/install.sh production --check` (`ops/install.sh staging --check` for staging). It writes nothing, prints a diff for each installed file that differs, and exits 1 if any does. The installed version it prints is informational: `main` moves on without ops changes.

Production secrets live in `/etc/wisp/production.env` (mode 600), outside the repository. The API refuses to start without `TWO_FACTOR_ENCRYPTION_KEY_B64` (base64 of 32 random bytes, `openssl rand -base64 32`), which the owner sets there; changing it leaves every account with two-factor authentication on able to sign in only with backup codes. Its Redis key prefixes (`SESSION_REDIS_KEY`, `EMAIL_VERIFICATION_REDIS_KEY`, `PASSWORD_RESET_REDIS_KEY`) take `wisp-` values.

### Email

Email goes through Scaleway Transactional Email, authenticated, with STARTTLS required (`production.compose.yml`).

- Every email comes from `EMAIL_FROM` in `/etc/wisp/production.env`. Unset, the sender is `"Wisp" <no-reply@localhost>`.
- Replies go to `EMAIL_REPLY_TO`, set in `production.compose.yml`. Unset or empty, emails have no Reply-To.
- The header image is `apps/web/public/email-header.png`, one transparent file for light and dark; emails already sent keep loading it from its address. The footer links to `/help#official-addresses`. Both are at the address in `WEB_BASE_URL`.
- Mail apps offer their own unsubscribe button on an import reminder only when the email's DKIM signature, which Scaleway adds, lists `List-Unsubscribe` and `List-Unsubscribe-Post` in `h=`.
- `apps/web/public/bimi-logo.svg` is the sender logo (BIMI), the square app icon in the SVG Tiny PS format BIMI needs. A `default._bimi` DNS record on the sending domain names its address on the production web app. Mail apps that accept BIMI without a certificate can show it beside the sender. Gmail and Apple Mail also need a VMC or CMC certificate, which Wisp doesn't have. The web image probe checks the file's format.

### Claude categorization

The API calls the Anthropic API with `ANTHROPIC_API_KEY` from the production env file, and, with `AI_CATEGORIZATION_WEB_SEARCH_ENABLED=true`, the Brave Search API with `BRAVE_SEARCH_API_KEY` (the API refuses to start without it). A failed or over-budget search gives the model no results. Brave's dashboard caps `BRAVE_SEARCH_SUBSCRIBER_MONTHLY_BUDGET` spending. When the Anthropic API refuses a call before running it (the unavailable statuses, a connection failure or no credit; `isUnavailable` in the Claude categorization provider), transactions stay pending and queue retries, then hourly reconciliation, retry them. Any other failure, such as a 500 after the request was accepted, uses up the job's bounded retries and leaves its rows `FAILED`; hourly reconciliation takes one of those only when an AI limit gave it a waiting date that has come, and the next API start retries them all, so restart the API once such an outage clears.

### Merchant logos

`MERCHANT_LOGOS_ENABLED=true` in `/etc/wisp/production.env` turns merchant logos on. The first start identifies every existing merchant and fetches each confirmed site's icon, so expect a few minutes of model calls and outbound HTTPS requests to merchant sites, DuckDuckGo's icon service and, with `LOGO_DEV_SECRET_KEY` set, logo.dev. logo.dev's free plan has a monthly credit allowance; when it runs out, logos come from the merchants' sites and logo.dev is asked again the next day.

### Bank sync

`BANKING_INTEGRATION_ENABLED` (on unless set to `false`) lets the API talk to Enable Banking and needs `ENABLE_BANKING_API_URL`, `ENABLE_BANKING_APPLICATION_ID`, `ENABLE_BANKING_REDIRECT_URL` and the key; with it off none of them is needed. Each account also needs its own bank sync: accounts made before it existed have it, and new accounts get `BANK_SYNC_DEFAULT` (off unless `true`). The API refuses to start with `BANK_SYNC_DEFAULT=true` and the integration off, or with `BANK_SYNC_DEFAULT` and `FILE_IMPORT_ENABLED` both off, so production's env file needs `FILE_IMPORT_ENABLED=true`.

### Statement file import

`FILE_IMPORT_ENABLED=true` in `/etc/wisp/production.env` turns statement file import on, and `FILE_IMPORT_MAPPER_ENABLED=true` lets a file in no known layout have its columns worked out by one model call on a masked sample; the mapper needs `ANTHROPIC_API_KEY`.

### Push notifications

`WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY` and `WEB_PUSH_VAPID_SUBJECT` (a `mailto:` contact) in `/etc/wisp/production.env` turn push alerts on; generate the pair once with `npx web-push generate-vapid-keys`. Without them, Settings says the server sends no notifications. Changing the pair ends every device's subscription: on each device, turn notifications off and allow them again in Settings › Notifications. Pushes go out to the browser vendors' push services.

### Operator alerts

`OPERATOR_ALERT_EMAIL` in `/etc/wisp/production.env` is where the API emails the operator about things no user sees. Unset or empty, nothing is sent. The sending is in `apps/api/src/app/core/operator-alert/`; the code that calls it decides when. It sends one when:

- a scheduled bank sync run fails as a whole, or can't be scheduled when the API starts. The email about a failed run names the kind of error, never its message. A failure of one connection sends none, because its owner gets that connection's own alerts.
- Wisp gives up closing a bank consent it no longer keeps.
- an account that looks unused has a newer login.
- sign-ups reach the daily limit.
- people asked for banks Wisp can't read yet, or files from a known bank didn't match its layout.

Each is sent at most once a day, and a failed run once a day per kind of error. The email job's id holds the kind and the date, so restarts and several API instances don't send it twice.

### Error tracking

`BUGSINK_DSN` and `BUGSINK_WEB_DSN` (the `api` and `web` projects' DSNs) in `/etc/wisp/production.env` send unexpected errors from the API and the web app to Bugsink, without request or account data or the error's message (`apps/api/docs/errors.md`, "Error reports"); unset, nothing is sent. CI's `Web image` job uploads the web app's source maps with the repository secret `BUGSINK_AUTH_TOKEN`, a Bugsink token limited to creating releases and uploading files.

### Backups

`wisp-backup.timer` (`ops/systemd/`) schedules `backup.sh`. Each run takes a validated `pg_dump` into `~/backups/wisp` (delete manual `wisp-pre-*.dump` files within 30 days) and uploads it with restic over SFTP to the Hetzner Storage Box in Helsinki, encrypted; retention is in `backup.sh`. A failed dump, upload or prune fails the unit; a failed upload keeps the local dump. The Storage Box's automatic snapshots (Hetzner console) keep copies the server cannot delete.

Restic reads `RESTIC_REPOSITORY` (such as `sftp:u000000.your-storagebox.de:wisp`) and `RESTIC_PASSWORD` (letters and digits, typed by the owner, who keeps a copy off the server) from `/etc/wisp/backup.env` (mode 600, owned by the deploy user). Setting up the repository, restoring by hand and rebuilding a lost server from Helsinki are in [`docs/backups.md`](../docs/backups.md).

### Restore drill

`wisp-restore-drill.timer` runs `restore-drill.sh`, which restores the newest snapshot and compares it with live (checks in the script, tolerances in the unit). A table a migration added since the snapshot fails it until the next backup; rerun with `sudo systemctl start wisp-restore-drill.service`. It runs on the 2nd at 09:15, clear of the 6-hourly backups, since a backup's prune holds restic's exclusive repository lock and a restore cannot start while it does.

### Failure emails

Every production unit's failure runs `failure-email.sh` (enforced by `test-backup.sh`), which emails `OPERATOR_ALERT_EMAIL` the unit's journal tail through the API's own SMTP settings. Without `OPERATOR_ALERT_EMAIL` or `EMAIL_FROM` the hook fails and the alert stays in the journal (`journalctl -u 'wisp-failure-email@*'`).

### Staging copy

`wisp-staging-copy.timer` (`wisp-staging-copy.sh`, `wisp-staging-copy-serve.sh`) builds staging's encrypted owner-only copy nightly: see [`docs/staging-feed.md`](../docs/staging-feed.md).

### Public entry

Caddy (`caddy` in `production.compose.yml`, configured by `Caddyfile`) publishes ports 80 and 443 on every host address and is the only way in from the internet. It gets and renews Let's Encrypt certificates for the app, bare and `www` domains, proxies the app domain to web and redirects the other two there. Caddy sends `Strict-Transport-Security`; web's Nginx sends every other security header. HTTP/3 is off, so the host firewall needs TCP 80 and 443 only. Web's loopback port stays for the deploy's health checks. Until launch, Caddy answers `403` to `/api/auth/signup` and below; deleting that rule opens sign-up.

Caddy retries each name's certificate until the name resolves to the host. A `Caddyfile` change reaches Caddy after `sudo ops/install.sh production` and `docker compose -p wisp-production exec caddy caddy reload --config /etc/caddy/Caddyfile`.

### New host

`ops/wizard.sh setup` brings a fresh Ubuntu 26.04 LTS server to this baseline and `ops/wizard.sh env` fills its env file, each root command approved by the owner: [`docs/new-host.md`](../docs/new-host.md).

### Network boundary

The networks in `production.compose.yml` give web no path to the database or cache, and Caddy a path to web only. Do not mark `default` internal: the API needs outbound access.

The `proxy` network has a fixed subnet so Caddy gets a static address outside the range Docker assigns to web. Caddy replaces any `X-Forwarded-For` a client sends with the client's address, and web's Nginx takes the client address from `X-Forwarded-For` only on requests from Caddy's address, so the API sees real client addresses while local processes and other containers cannot set their own. Staging's Tailscale sidecar uses the same address on its own daemon (`staging/README.md`), since both run the same web image. Changing the address needs the matching change in `apps/web/nginx/wisp.conf` and in both environments' Compose files; the web security-headers probe reads Caddy's address from `production.compose.yml`. Network changes in the Compose file reach running containers only when they are recreated: after `sudo ops/install.sh production`, recreate web (`deploy.sh` only does that when an image changes) and then Caddy.

### Container privileges

Every production container runs with `no-new-privileges` and drops all Linux capabilities. The API runs as uid and gid 10001, set by number in the host-owned Compose file so an image cannot switch itself to root. Production uses the root Docker daemon without user namespaces, so a container uid is the same host uid: 10001 belongs to no host account, while the image's own `node` user (1000) would be the production server's admin user, who can use sudo. The API reads the banking key as that uid, so the key file at `ENABLE_BANKING_PRIVATE_KEY_HOST_PATH` belongs to that admin user and group 10001, mode 0440, which also keeps it readable for uid 1000 during a switch or rollback. A uid change goes into the Compose file and the key's group together. The official PostgreSQL, Redis and Nginx images start as root to fix ownership and switch to their service user, and Caddy binds ports 80 and 443, so each keeps only the capabilities that needs (`cap_add`). Like network changes, these reach running containers only when recreated: after `sudo ops/install.sh production`, recreate PostgreSQL, Redis, API and web, then Caddy. Set the key's group before the API moves to a new uid; it also works for the old one, so a rollback only reinstalls the previous Compose file.

### Logs

Containers log to the host journal (`production.compose.yml`). Web's access log holds client IP addresses, so `sudo ops/install.sh production` installs `ops/journald/wisp.conf` (30 days, host-wide) and restarts journald when it changed; recreate services to switch their driver.

The address a mail app's unsubscribe button calls holds the code that turns the reminder off, so no log keeps it: web's Nginx logs neither requests to it nor their errors, and Caddy, which logs only failed requests, writes `REDACTED` in the code's place. `test-caddy-logs.sh` and the web security-headers probe check this.

### Read-only database access

`wisp_readonly` reads every `public` table, read-only, 30-second timeout. Dumps omit roles; a rebuilt server recreates it (`docs/backups.md`).

### Read-only Redis access

Redis's default user has no password and full rights; the API uses it from the `default` network. For inspection, Redis also defines `wisp_readonly` (`production.compose.yml`), which can list and count keys and read `banking:*` keys only, so session values stay out of reach. Key names it lists include session ids, which are useless without the session secret that signs the cookie. Connect with `docker exec wisp-production-redis-1 redis-cli --user wisp_readonly --pass unused <command>`. Redis enforces these limits only on a connection logged in as `wisp_readonly`: without `--user` and `--pass`, or with a later `--user`, `AUTH` or `-a`, `redis-cli` gets the default user's full rights. Whoever runs `docker exec` chooses the user. The user takes effect when Redis is recreated after `sudo ops/install.sh production` (`docker compose up -d redis`); the data in its `/data` volume carries over.

### Egress firewall

`wisp-api-egress.service` runs `wisp-api-egress.sh` (installed as `/usr/local/sbin/wisp-api-egress`) at boot, after Docker. It loads the nftables table `wisp_api_egress`, which keeps the API reaching only DNS and the internet even if code escapes the container. It covers uid 10001 on the host and new connections from the Compose networks to private, link-local, tailnet or host addresses; traffic within one network is untouched. The script finds the networks' bridges each run and fails if one is missing, so after `sudo ops/install.sh production` changes the script or its unit, or after one of those networks is recreated, run `sudo systemctl reload wisp-api-egress`. A new server enables it once with `sudo systemctl enable --now wisp-api-egress`.

## Staging

An isolated rootless Docker daemon (`wisp-staging-docker.service`) runs a separate copy of the stack on `http://127.0.0.1:8119/` and, through its own Tailscale sidecar, at `https://wisp-staging.<tailnet>.ts.net/` for testing on mobile devices. Deploy any API/web pair with one command; an omitted component keeps its current image:

```bash
ops/install.sh staging                         # after changing ops/
wisp-deploy staging --api pr-115 --web main
```

A successful deploy refreshes the staging database from production data, so staging stays on loopback and the tailnet: no Funnel, port forward or other route. See [`staging/README.md`](staging/README.md).
