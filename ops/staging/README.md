# Staging

Staging is a separate copy of Wisp on its own machine, apart from the production server, deployed with `wisp-deploy staging pr-<n>` (see [`../README.md`](../README.md)).

## Layout

- Rootless Docker daemon: socket `$XDG_RUNTIME_DIR/wisp-staging/docker.sock`
- Compose project `wisp-staging`: its own PostgreSQL, Redis, Mailpit, API, web, volumes and networks
- Compose project `wisp-staging-tailscale`: the Tailscale sidecar giving staging its own tailnet device, `wisp-staging`, on the same daemon. Staging deploys recreate it only when its pinned image changes.
- Config, in `~/.config/wisp-staging/`: `ops/install.sh staging` puts the Compose files (`ops/staging/docker-compose.yml` as `staging.compose.yml`) and the refresh script there. Two env files are made by hand: `staging.env` with the secrets, the tailnet origin and the deployed image digests (Setting up), and `feed.env` with its keys (Database feed)
- URLs: app `http://127.0.0.1:8119/` and `https://wisp-staging.<tailnet>.ts.net/`; public site `http://127.0.0.1:8120/` and the same tailnet host on port 8443; Mailpit `http://127.0.0.1:8125/`, loopback only

## Setting up

Run these steps on a new machine as the staging user, from the repository root. Keep the order: the first deploy creates the network that the tailnet device joins, and later deploys need that device and the feed.

1. Put the env file and the Docker service in place by hand, because `ops/install.sh staging` installs neither:

   ```bash
   install -D -m 600 ops/staging/staging.env.example ~/.config/wisp-staging/staging.env
   install -D -m 644 ops/systemd/wisp-staging-docker.service ~/.config/systemd/user/wisp-staging-docker.service
   systemctl --user daemon-reload
   systemctl --user enable --now wisp-staging-docker.service
   ```

   - In `staging.env`, replace every placeholder and delete the `WISP_API_IMAGE` and `WISP_WEB_IMAGE` lines. Without them `wisp-deploy` starts the whole stack for the first time and writes them itself. Until it has, every other Compose command on the staging project fails.
   - The service runs `~/bin/dockerd-rootless.sh`, so install Docker's rootless files in `~/bin` first. It is a user service: it starts when the staging user logs in, or at boot after `loginctl enable-linger`.

2. Install the deploy tooling and run the first deploy. It leaves the database without production data:

   ```bash
   ops/install.sh staging
   ~/.local/bin/wisp-deploy staging main
   ```

3. Log in the tailnet device (Tailnet device).
4. Set up the database feed (Database feed). The next deploy that changes an image fills the database from it, and fails without it.

## Deploying

- `wisp-deploy staging pr-<n>` deploys the PR's newest image of the API, the web app and the site, so a web-only head keeps the PR's last API image. An app the PR never built gets `main`; a PR without any image stops the deploy. `wisp-deploy staging main` puts all three back.
- `--api <tag>`, `--web <tag>` and `--site <tag>` mix versions instead; an app you leave out stays as it is. A `sha-` tag takes the full commit id and exists only where that app was rebuilt.
- Exit codes: 0 when the stack is healthy, 1 when the deploy failed, and 75 when another deploy holds the lock.
- `wisp-deploy` and the refresh script run from the installed copy, not the checkout. `ops/install.sh staging` installs whatever the checkout's `HEAD` is (production's install refuses anything but the fetched main) and records that commit in `$HOME/.local/lib/wisp-deploy/VERSION`. Compare it with the fetched main before deploying, and reinstall from a main checkout when `ops/` has moved; an older installed copy lacks the fixes merged since.
- The API container gets only the variables listed under its `environment:` in `ops/staging/docker-compose.yml`; there is no `env_file`. A new API setting reaches staging only through a line there.
- What is deployed: the containers' `org.opencontainers.image.revision` labels (the deploy log prints them) and `http://127.0.0.1:8119/api/health`. The staging API is limited to one CPU.

## Public site

`wisp-deploy staging --site <tag>` deploys the site alone and doesn't refresh the database. Until its first deploy staging runs no site. An unhealthy site goes back to its previous image.

A machine whose tailnet device was started before the site existed needs the new port once, because the sidecar keeps the serve file it started with:

```bash
ops/install.sh staging
~/.local/bin/wisp-deploy staging --site main
DOCKER_HOST=unix://$XDG_RUNTIME_DIR/wisp-staging/docker.sock docker compose -f ~/.config/wisp-staging/tailscale.compose.yml up -d --force-recreate --wait tailscale
```

## Signing in

Sign in with a synthetic account, never a restored login: `POST /api/auth/signup` with a random `@example.test` address, read the code from Mailpit (`http://127.0.0.1:8125/api/v1/messages`), then `POST /api/auth/signup/verify` with the code and the same password; its reply sets the session cookie. Send `Origin` set to the configured web origin on every write. The session cookie is `Secure` (staging runs with `NODE_ENV=production`), so over loopback HTTP send it back by hand in a `Cookie` header. The next database refresh deletes the account.

## Safety

Staging makes no billable AI calls and no bank calls: `ops/test-staging-compose.sh` fails unless the Compose file hard-codes those switches off and passes the API no provider key. Statement file import is on there, so it can be tried, with the mapper off. Merchant logos show from the copied database only (`MERCHANT_LOGOS_CACHED_ONLY`): staging never looks for new ones. An account restored from production shows them; a synthetic account, or a merchant first seen on staging, shows category icons.

## Database refresh

After a deploy changes an image, `wisp-staging-refresh.sh` restores production data from the feed (below) into a temporary staging database, applies the current schema, clears provider sessions, sync scheduling and two-factor settings, swaps it in, flushes staging Redis and health-checks the stack. If staging is unhealthy after the swap, the previous database is put back. It never connects to production's database. `wisp-staging-refresh.sh seed --confirm-seeded-reset` does the same with seed data instead.

Restored bank connections are marked `EXPIRED` with provider sessions, consent and sync scheduling cleared. Past sync runs and their balances stay: reports work out earlier balances from them (`apps/api/docs/totals-and-reports.md`, "Balances over time"). Retained accounts, balances and transactions stay visible in Home with a reconnect warning.

The restored data includes production logins, which is why staging is reachable only on loopback and from the tailnet, through its own device. Never enable Funnel on it. Production sessions are not copied, so sign in again after a refresh. Two-factor authentication is off on every restored account, because its secrets are encrypted with production's key, which staging does not have: sign in with the production password alone. Operator pages need two-factor, so set it up again on staging before opening them.

## Database feed

A refresh takes production data from the production server's nightly owner-only copy (`../README.md`, Staging copy). It fetches the newest over SSH as `STAGING_FEED_SSH` from `~/.config/wisp-staging/feed.env` (template `feed.env.example`; the server's `wisp-staging-feed` account), with the key and pinned host key in `~/.config/wisp-staging/feed-ssh/` (`id_ed25519`, `known_hosts`). It decrypts the copy with the secret key in `~/.config/wisp-staging/feed-gnupg/` into a private work directory under `~/.local/state/wisp-staging/`, deleted when the run ends, and fails unless the restored copy holds exactly one account.

Setting it up on both machines: [`docs/staging-feed.md`](../../docs/staging-feed.md).

## Tailnet device

The sidecar uses userspace networking and no capabilities. It serves HTTPS on 443 proxied to web, and on 8443 to the site, over the `wisp-staging-tailscale` network, where it has the fixed address `10.213.47.2` that web's Nginx trusts for `X-Forwarded-For`, the address Caddy holds in production (`../README.md`, Network boundary). That network lives on the staging daemon, so the address does not collide with production's.

`STAGING_WEB_BASE_URL` in `staging.env` holds the tailnet origin (`https://wisp-staging.<tailnet>.ts.net`, no trailing slash). The API accepts the app's own origin, and the public site's for reading the example account's answers only, so with it set, CORS, CSRF-checked requests and emailed links use the tailnet origin; the loopback URL still serves the app and health checks. Unset, the origin is `http://127.0.0.1:8119`. A changed value reaches the API when it is recreated: any deploy that changes an image does that through the database refresh, and `compose up -d --force-recreate api web` on the staging project does it without a deploy (web too, since its Nginx resolves the API address at startup).

The node is logged in once with a one-off auth key and keeps its identity in the `wisp-staging-tailscale_wisp_staging_tailscale_state` volume. Log in right after the first deploy, which creates the `wisp-staging-tailscale` network and doesn't touch the sidecar: on the staging daemon, start the sidecar with the key passed once as `TS_AUTHKEY` (for example through a temporary override file), then recreate it without the key. Every later deploy starts a missing sidecar before the apps, and fails if it isn't logged in. If one ran too early, delete `~/.local/state/wisp-staging/failed-pins-tailscale` after logging in.
