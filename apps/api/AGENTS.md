# Wisp API Agent Instructions

Paths are relative to `apps/api` unless they start at the repository root.

## Read before touching

- `src/app/modules/banking/` and `src/app/modules/notifications/`: `docs/banking-invariants.md`. Code that writes derived values (categories, own transfers, exchanges, recurring series, merchant keys): `docs/derived-data-writes.md`.
- The reporting currency and amount conversion (`src/app/modules/banking/amount-conversion/`): `docs/reporting-currency.md`.
- `src/app/modules/file-import/`, and sync's handling of imported rows (`src/app/modules/banking/sync/sync-sweep.ts`, the takeover in `src/app/modules/banking/transactions/bank-transaction-persistence.service.ts`): `docs/file-import.md`.
- `src/app/modules/banking/categorization/`: `docs/categorization.md`.
- `src/app/modules/banking/bank-logos/`: `docs/bank-logos.md`.
- `src/app/modules/banking/merchant-logos/`: `docs/merchant-logos.md`. Logos are for display and merchant spending totals only: categories, merchant keys and recurring payments never read them. Recurring detection reads only the merchant's identified `kind`.
- `src/app/modules/banking/recurring/`: `docs/recurring-detection.md`.
- `src/app/modules/auth/`, `src/app/core/session/` and `src/app/core/personal-access-token/`: `docs/auth-and-sessions.md`.
- Anything calling Enable Banking or Claude, or tests that mock them: `docs/provider-testing.md`.
- E2E setup, test helpers, seeds, Compose stacks, `NODE_ENV`, image consumers: `docs/e2e-and-seeding.md`.
- `Dockerfile`, migrations: `docs/migrations-and-image.md`. Deploy scripts, host units and staging: root `ops/README.md`.
- `src/app/modules/banking/mcp/` and the hosted MCP endpoint: `docs/mcp.md`.
- `src/app/modules/operator/` and the account counts (`src/app/modules/account/account-counts.ts`): `docs/operator-and-account-counts.md`.

## Commands and traps

- `lint` and `format` rewrite files. Run Prettier only on files you changed.
- Run known unit files with `npx jest --runTestsByPath <file> --runInBand` and E2E files with `npm run test:e2e -- --runTestsByPath <file>`: a plain path pattern is a regex over absolute paths, so a word in the worktree path can select the whole suite.
- `npm run test:e2e*` gives each checkout its own Compose stack on Docker-assigned ports and removes it when Jest exits, so worktrees run in parallel; two runs in one checkout still share it. Each spec file's boot drops the test schema, so never point `.env.test` at a database you care about.
- `npm run db:seed` truncates and recreates the `public` schema: run it only against a disposable database.
- The `input` sections of `src/app/modules/banking/categorization/providers/claude-categorization-contract.json` are generated (`npm run contract:input`); see `docs/categorization.md` before editing it.

## Tests

- E2E first: prove ownership, cascades, locking, delivery and queue behavior against real PostgreSQL, Redis and Mailpit. Unit tests are for ordering invariants before side effects, fault injection and pure functions over provider payloads; drop mocked wiring tests once E2E covers the property.
- Route authentication (401, 403 `EMAIL_NOT_VERIFIED`, token-readable routes) is covered once in `test/e2e/auth/auth-guard.e2e.spec.ts`, which fails for a protected route missing from its tables.
- Every route also needs an entry in `test/e2e/security/cross-account-routes.ts`; the cross-account suite fails for a route missing from it.
- Use `it.each` tables for validation cases.
- A TypeORM `select: false` column is `undefined` on every plain find, so asserting it is `undefined` proves nothing; assert a selected companion column or `addSelect` it.
- Compare database read-backs, not the object `save` returned: `numeric` columns change string scale on the first read.
- Dates a test compares with the run date (sync windows, "more than N days back") derive from it: `addDays(dateInAppTimeZone(new Date()), -n)`. A fixed date passes until the calendar reaches it, then fails every PR at once.
- Mocked provider replies answer by the account or request they belong to, not by call order: rows saved together share a `createdAt`, so a read ordered by it alone can return them in either order.

## Code rules

- When a service moves into `core`, move the smallest shared contract (response type, error code, message constant) down with it, and type-check the test files too: the Nest build (`tsconfig.build.json`) excludes them.
- HTTP request and response shapes come from `@wisp/contracts` (root `packages/contracts`). Controllers declare return types with them. Request bodies and queries are checked by the contract's zod schema through the API's validation pipe. Neither request nor response shapes are redefined in the API. Rerun `npm run contracts:build` after editing the package. Type-check only with `npm run typecheck`: it rebuilds the contracts first and includes the test files, while a bare `tsc` reads the contracts' last build and reports errors that aren't there.
- Services throw typed Wisp errors with a contract error code, and the global exception filter turns them into the one error body. HTTP exceptions belong only in controllers, guards and pipes.
- Before writing a date, text or error helper, look in `src/app/core` and `banking.utils.ts`. One name has one meaning everywhere.
- Use Nest's own mechanism before writing one. A request limit is a named `@Throttle` window. `sliding-window-limiter.ts` is only for a limit that must stay silent inside a flow.
- Data access goes through a repository or the query builder. Raw SQL appears only where a Postgres feature needs it, in the files `eslint.config.js` allows, read through the typed query helper.
- Every account-owned query includes the user's account id, through the owner helpers (`createOwnerScopedQuery`, `ownedBankAccountSql`, `ownedTransactionSql`, and `ownedImportSql` for rows owned through their import).
- Queue changes touch the feature's `*-queue.constants.ts` file and its processor/service together; `src/app/core/queue/` holds the shared connection and the email queue's constants. Jobs carry ids, never financial payloads.
- Code for one bank goes in a file named after the bank, and a general file never holds a bank's rule. Where file import's files go: `docs/file-import.md`, "Folders".
- A function that runs steps in a fixed order reads as a list of named steps.
