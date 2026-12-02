# E2E environments and seeding

## Environment selection

- `NODE_ENV` picks the env files (`src/app/core/config/config.module.ts`): `.env.<env>.local` first, then `.env.<env>`. Variables already in the process environment win over both, so an inherited `NODE_ENV=production` or exported `DB_*`/`ENABLE_BANKING_*` values silently retarget jest, `db:seed` or `build`. Prefix test commands with `NODE_ENV=test` when the shell may carry other values, and never `export` a one-off env file into a long-lived shell.
- `test/setup/e2e.setup.ts` sets `NODE_ENV=test` and the AI flags before importing `AppModule`.
- Test stacks (`.env.test`, `apps/web/docker-compose.e2e.yml`) give new accounts bank sync (`BANK_SYNC_DEFAULT=true`), and seeded accounts take the same default. A spec about file-first accounts calls `startNewAccountsFileFirstE2e()`, which turns the default off and file import on, as in production. Accounts a spec saves through the repository get the column default, no bank sync.

## Schema behavior per environment

`src/app/core/database/database.module.ts` decides per environment whether boot drops the schema, synchronizes from entities or runs migrations.

- A `NODE_ENV=test` API drops the schema on boot, so anything seeded before it finishes booting is wiped. Seed a long-lived test API after it reports healthy. The symptom is every seeded login failing with 401 while the seed itself logged success.
- For a long-lived API used by browser tests against a disposable database, seed first and then run the API in development mode with `DB_SYNCHRONIZE=true`; never point that at real data.
- `npm run db:seed` truncates and recreates `public` before seeding; `db:schema` creates tables from entities without data. Production has no baseline migration, so a fresh production database needs `node dist/scripts/schema.js` first.
- Synchronize creates tables and indexes, not triggers or SQL functions. A migration that installs anything beyond entities must be safe to rerun, return early while its tables do not exist (a fresh production database runs migrations before `dist/scripts/schema.js` synchronizes), and be listed in `SCHEMA_EXTRA_MIGRATIONS` (`src/app/core/database/synchronized-schema-extras.ts`, whose spec fails on a migration missing from it), which runs after every synchronize. Otherwise tests pass on a schema production does not have.

## Disposable stacks

`npm run test:e2e*` runs Jest through `scripts/e2e-stack.mjs`, which starts `docker-compose.test.yml` as a project named after the checkout's path (printed as `E2E stack: ...`) on free host ports, passes those ports to Jest over the env files, and removes the stack when Jest exits, fails or is interrupted. Runs in different worktrees therefore do not interfere; two runs in the same checkout still share one project. It first stops on packages that differ from `package-lock.json` (run `npm ci` in `apps/api`).

- Run single files through the stack: `npm run test:e2e -- --runTestsByPath <file>`. A bare `npx jest` on an E2E spec has no stack to reach.
- `docker-compose.dev.yml` uses fixed container names. Web E2E (`apps/web/docker-compose.e2e.yml`, project `wisp-web`) uses fixed container names and host ports, so only one web E2E stack runs per host.
- For any other parallel stack (a host-run API for browser tests), use a unique project name and host ports through a temporary override file kept outside the repo (`ports: !override`). Override `REDIS_URL` as well as `REDIS_PORT`: the app and BullMQ read only `REDIS_URL` (`src/app/core/redis/redis.module.ts`, `src/app/core/queue/queue.module.ts`). The Mailpit helper derives its URL from `EMAIL_UI_PORT` (`test/utils/email-utils.ts`).
- Host-run processes reach Compose services through `127.0.0.1` and the published ports; service names resolve only inside the Compose network. Set host-facing values after sourcing every env file, since a `.local` file can replace them.
- Repeated auth setup can exhaust the login rate limit or leave sessions behind; reset only the disposable Redis (`FLUSHDB` on that container) or wait for the TTL.
- A "started" log line proves only that bootstrap happened once. Before reporting a background API live, check the PID, the listener and `GET /health`.
- Before tearing anything down, check `docker compose ls --all`; never run `down` on a project you did not start.

## Seeded data

- API E2E setup boots the application and runs `seedAccounts` for each spec file. It does not load the full banking dataset: create the rows a spec depends on with `BankingFixtures`.
- `scripts/seed-data/seed.constants.ts` holds the synthetic accounts. Tests that change account data use the account dedicated to that flow, not the shared `VERIFIED` one; scenarios that need their own banking totals use an isolated user.
- `npm run db:seed` and API-backed web E2E run the full seed (`scripts/seed.ts`). `apps/web/test/auth.setup.ts` in the web app only logs those accounts in and saves their sessions; it does not seed.
- `seedBankingData` is a full synthetic dataset with fixed row IDs, not a per-user fixture factory: do not make feature assertions depend on its exact contents.
- Data a test counts as a whole goes under its own user (as in `scripts/seed-data/seed-recurring-data.ts`), so default pagination fixtures keep their counts.

## Reusing test setup

- Helpers live in `test/setup/e2e.setup.ts` (the app, `loginAgent`, feature opt-ins called at module scope) and `test/utils/`. `lockWaits` (`test/utils/wait-utils.ts`) lets a race test wait until a request reaches a lock; Mailpit reads wait for the email queue to drain, so an absent email is really absent.
- Use `BankingFixtures` (`scripts/seed-data/banking-fixtures.ts`, valid defaults; pass only the fields a test depends on) for persisted connections, accounts and transactions. Use `test/fixtures/bank-transaction.fixture.ts` for an in-memory entity in unit tests; it does not set up database relationships or replace persisted fixtures.
- Use `createBankingOwner` (`test/utils/banking-utils.ts`) for an isolated user with real signup, verification and login, plus one connection and an empty bank account. Pass the base currency explicitly and keep scenario rows local.
- Share repeated setup mechanics and required record fields, not the inputs and assertions that explain a scenario. Keep dates, amounts, category states and ownership explicit when the behavior depends on them.
- Keep a helper in its spec when only that spec uses it. Move it into `test/utils` or `test/fixtures` when multiple specs need the same contract; do not build generic repository or provider mocks around unrelated tests.
- Split a spec along feature boundaries only when the resulting setup is clearer. Each API E2E file boots its own application and schema, so splitting is not a test-speed optimization.

## Web E2E against this API

Web E2E (`apps/web`) runs an API image and seeds it inside the container. In CI that image is built from the same commit whenever the change touches `apps/api`, so a seed or route change here reaches web E2E in the same PR.

- If only the changed feature fails in web E2E while auth and unrelated pages pass, check the image first: inspect `dist` in the pulled image for the route, field or seed marker. A missing route is version skew; never weaken web assertions to match an older API.
- The runtime image ships no env files (`scripts/runtime-image-smoke.js`). Consumers that run it with `NODE_ENV=test` pass their own synthetic config; before dropping a file or default from the image, grep `apps/web/docker-compose.e2e.yml` and `.github/workflows/ci.yml` for what they rely on.

## Cross-account suite

`test/e2e/security/cross-account.e2e.spec.ts` seeds two owners with a row in every table an account owns, then calls every route as the second owner with the first owner's ids. Each reply must have its exact status and none of the first owner's stored values, and the first owner's rows must stay unchanged. It fails on a route missing from `test/e2e/security/cross-account-routes.ts` and on a table missing from `OWNED_ROWS` or `SHARED_TABLES`.

- A route that takes an id expects the refusal its ownership check gives (usually 404); a validation error proves nothing.
- A new account-owned table needs its ownership clause and a row in `seedOwner`.

## Timeouts

- `test/setup/e2e.setup.ts` gives app boot a long timeout because a cold CI runner exceeds Jest's 5 s default. If CI repeats an identical mass failure in one spec, grep the log for `Exceeded timeout of 5000 ms for a hook` before calling it a flake.
- Specs that wait for several email deliveries raise their own timeout (`test/e2e/banking/bank-connection-alerts.e2e.spec.ts`). Do not shorten a mail helper's polling window to fit a default timeout.
- When Supertest requests overlap (concurrency or latency tests), bind the app's HTTP server to an ephemeral loopback port for the test and close it afterwards; otherwise Supertest starts and closes a listener per request and overlapping calls fail with `ECONNRESET`.
