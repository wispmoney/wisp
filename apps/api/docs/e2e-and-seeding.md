# E2E environments and seeding

## Environment selection

- `NODE_ENV` picks the env files (`src/app/core/config/config.module.ts`): `.env.<env>.local` first, then `.env.<env>`. Variables already in the process environment win over both, so an inherited `NODE_ENV=production` or exported `DB_*`/`ENABLE_BANKING_*` values silently retarget jest, `db:seed` or `build`. Prefix test commands with `NODE_ENV=test` when the shell may carry other values, and never `export` a one-off env file into a long-lived shell.
- `test/setup/e2e.setup.ts` sets `NODE_ENV=test` and the AI flags before importing `AppModule`.
- Test stacks (`.env.test`, `apps/web/docker-compose.e2e.yml`) give new accounts bank sync (`BANK_SYNC_DEFAULT=true`), and seeded accounts take the same default. A spec about file-first accounts calls `startNewAccountsFileFirstE2e()`, which turns the default off and file import on, as in production. Accounts a spec saves through the repository get the column default, no bank sync.

## Schema behavior per environment

`src/app/core/database/database.module.ts` decides per environment whether boot drops the schema, synchronizes from entities or runs migrations.

- A `NODE_ENV=test` API drops the schema on boot, so anything seeded before it finishes booting is wiped. Seed a long-lived test API after it reports healthy. The symptom is every seeded login failing with 401 while the seed itself logged success.
- For a long-lived API used by browser tests against a disposable database, seed first and then run the API in development mode with `DB_SYNCHRONIZE=true`; never point that at real data.
- `npm run db:schema` creates tables from entities without data. Production has no baseline migration, so a fresh production database needs `node dist/scripts/schema.js` first.
- Synchronize creates tables and indexes, not triggers, SQL functions or seeded rows. A migration installing anything else must be safe to rerun, return early while its tables do not exist (a fresh production database runs migrations before `dist/scripts/schema.js` synchronizes), and be listed in `SCHEMA_EXTRA_MIGRATIONS` (`src/app/core/database/synchronized-schema-extras.ts`, whose spec fails on a migration missing from it), which runs after every synchronize. Otherwise tests pass on a schema production does not have.

## Disposable stacks

`npm run test:e2e*` runs Jest through `scripts/e2e-stack.mjs`, which starts `docker-compose.test.yml` as a project named after the checkout's path (printed as `E2E stack: ...`) on free host ports, passes those ports to Jest over the env files, and removes the stack when Jest exits, fails or is interrupted. Worktrees therefore run in parallel; two runs in one checkout share a project. It first stops on packages that differ from `package-lock.json` (run `npm ci` in `apps/api`).

- Run single files through the stack: `npm run test:e2e -- --runTestsByPath <file>`. A bare `npx jest` on an E2E spec has no stack to reach.
- `docker-compose.dev.yml` uses fixed container names. Web E2E (`apps/web/docker-compose.e2e.yml`) takes its project and host ports from `WISP_E2E_*` variables (`apps/web/docs/env-boundaries.md`).
- For any other parallel stack (a host-run API for browser tests), use a unique project name and host ports through a temporary override file kept outside the repo (`ports: !override`). Override `REDIS_URL` as well as `REDIS_PORT`: the app and BullMQ read only `REDIS_URL` (`src/app/core/redis/redis.module.ts`, `src/app/core/queue/queue.module.ts`). The Mailpit helper derives its URL from `EMAIL_UI_PORT` (`test/utils/email-utils.ts`).
- Host-run processes reach Compose services through `127.0.0.1` and the published ports; service names resolve only inside the Compose network. Set host-facing values after sourcing every env file, since a `.local` file can replace them.
- Testing a request limit: `docs/request-limits.md`, "Tests". Repeated auth setup leaves sessions behind; reset only the disposable Redis (`FLUSHDB` on that container) or wait for the TTL.
- Before reporting a background API live, check the PID, the listener and `GET /health`, not a "started" log line.
- Before tearing anything down, check `docker compose ls --all`; never run `down` on a project you did not start.

## Seeded data

- Each spec file's start-up empties Redis, boots the application, recreates the schema and runs `seedAccounts` (about 3 s). Every queue is emptied before seeding and after each test, so leftover jobs never reach later mocks.
- `scripts/seed-data/seed.constants.ts` holds the synthetic accounts.
- `npm run db:seed`, web E2E and Lighthouse run the full seed (`scripts/seed.ts`): API E2E accounts, development data, an account holding the example account (`packages/contracts/docs/example-account.md`), Lighthouse's owners (`apps/web/lighthouse/sign-in.cjs`) and web E2E's lifted sign-up limit.
- `seedBankingData` is a full synthetic dataset with fixed row IDs: assert nothing on its exact contents.
- Data a test counts as a whole goes under its own user (as in `scripts/seed-data/seed-recurring-data.ts`), so default pagination fixtures keep their counts.

## Reusing test setup

- Helpers live in `test/setup/e2e.setup.ts` (the app, `loginAgent`, feature opt-ins called at module scope) and `test/utils/`. `lockWaits` (`test/utils/wait-utils.ts`) lets a race test wait until a request reaches a lock; Mailpit reads wait for the email queue to drain, so an absent email is really absent.
- Every test makes its own owner with `createOwner` (`test/utils/owner.ts`): real signup and verification, then its `bankData` through the route web tests use ("Web E2E against this API"). The route runs a sync's follow-up, so a spec never does. Copy `test/e2e/banking/own-transfer.e2e.spec.ts`; `createVerifiedAccount` and `createBankingOwner` are wrappers older specs call.
- Under `NODE_ENV=test` no repeating job is scheduled, and a reporting currency change enqueues no conversion. For a repeating job's result, name it in the builder's `jobs` (run after `bankData`) or call `runJob` later. A spec about an enqueued job calls `enableQueuedJobsE2e()` at module scope, as `test/e2e/banking/reporting-currency-change.e2e.spec.ts` does; repeating schedules and boot-time jobs stay off.
- `BankingFixtures` (`scripts/seed-data/banking-fixtures.ts`) is for the seed and rows the route can't write, such as fields a job or outside provider fills in; the spec says why in a test name or its setup.
- `test/fixtures/bank-transaction.fixture.ts` makes in-memory unit-test entities.
- `configurationWith({KEY: value})` (`test/fixtures/configuration.fixture.ts`) is the `ConfigurationService` for unit tests: `Config` checks its names and values, and a setting left out reads as `undefined`, without the schema default.
- Share setup mechanics, not the inputs and assertions explaining a scenario: keep dates, amounts, category states and ownership explicit when the behavior depends on them.
- Move a helper into `test/utils` or `test/fixtures` once several specs need it; build no generic mocks.
- Split a spec only when the setup gets clearer: each file adds a start-up, so splitting doesn't speed tests.
- A test of what a categorization sweep sends runs in its own spec file, so no other test's waiting rows are in the database.

## Test lint

`eslint.config.js` holds the spec rules. Two shape how an E2E spec is written:

- `jest.spyOn` works only on `SPY_SEAMS`: outside providers (`docs/provider-testing.md`), clocks, database and Redis faults, loggers. For any other service, assert what it causes: a reply, a stored row, a queued job, an email.
- Only the sign-in specs in `SEEDED_ACCOUNT_SPECS` import seeded accounts.

## Web E2E against this API

Web E2E (`apps/web`) runs an API image and seeds it inside the container. In CI that image is built from the same commit whenever the change touches `apps/api`, so a seed or route change here reaches web E2E in the same PR.

- Web tests get bank data from `POST /test-data/bank-connections` (`src/app/modules/test-data/`, `bankData` in `apps/web/test/fixtures.ts`), registered only under `NODE_ENV=test` (`registersTestData`). It writes via the account-history writer; its contract lists the rest. With `AI_CATEGORIZATION_ENABLED=false`, as in web E2E, a real sync ends each row's wait (`docs/categorization.md`, "Pipeline order"), so the route puts back the state the test asked for, `PENDING` by default: web tests can show a row that is being categorized. Rows booked before `syncCoveredFrom` are stored as brought by an earlier sync, on the day they were booked.
- `POST /test-data/operator`, registered the same way, makes the caller an operator, so a web test can change the operator's settings for real. They hold for the whole stack: a test that changes them puts them back.
- The seed opens the demo; a new database has it closed.
- If only the changed feature fails in web E2E while auth and unrelated pages pass, check the image first: inspect `dist` in the pulled image for the route, field or seed marker. A missing route is version skew; never weaken web assertions to match an older API.
- The runtime image ships no env files (`scripts/runtime-image-smoke.js`). Consumers that run it with `NODE_ENV=test` pass their own synthetic config; before dropping a file or default from the image, grep `apps/web/docker-compose.e2e.yml` and `.github/workflows/ci.yml` for what they rely on.

## Cross-account suite

`test/e2e/security/cross-account.e2e.spec.ts` seeds two owners with rows in every owned table and calls every route as one with the other's ids: exact status, none of the other's values in the reply, the other's rows unchanged. A route missing from `test/e2e/security/cross-account-routes.ts`, or a table from `OWNED_ROWS` or `SHARED_TABLES`, fails it. An id route expects its ownership refusal (usually 404), not a validation error.

## Timeouts

- `test/setup/e2e.setup.ts` gives app boot a long timeout because a cold CI runner exceeds Jest's 5 s default. If CI repeats an identical mass failure in one spec, grep the log for `Exceeded timeout of 5000 ms for a hook` before calling it a flake.
- Specs that wait for several email deliveries raise their own timeout (`test/e2e/banking/bank-connection-alerts.e2e.spec.ts`). Do not shorten a mail helper's polling window to fit a default timeout.
- When Supertest requests overlap (concurrency or latency tests), bind the app's HTTP server to an ephemeral loopback port for the test and close it afterwards; otherwise Supertest starts and closes a listener per request and overlapping calls fail with `ECONNRESET`.
