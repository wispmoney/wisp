# Wisp API Agent Instructions

Paths are relative to `apps/api` unless they start at the repository root.

## Read before touching

- `src/app/modules/banking/connections/`, `src/app/modules/banking/bank-identity.ts` and `src/app/modules/banking/owned-rows-sql.ts`: `docs/bank-connections.md`.
- `src/app/modules/banking/sync/`, `src/app/modules/banking/alerts/` and `src/app/modules/notifications/`: `docs/bank-sync-and-alerts.md`.
- `src/app/modules/banking/transactions/` and the `bank-transaction*.ts` files beside it: `docs/bank-transactions.md`.
- `src/app/modules/banking/reports/`, `src/app/modules/banking/currency-exchange/`, `src/app/modules/banking/own-transfer/`, `src/app/modules/banking/bank-transaction-row-rules.ts`, and any new total or count of transactions: `docs/totals-and-reports.md`.
- `src/app/modules/banking/corrections/`, `src/app/modules/banking/join-undo/`, `src/app/modules/banking/tags/`, and any other write of an owner's edit: `docs/corrections-and-undo.md`.
- Code that writes derived values (categories, own transfers, exchanges, recurring series, merchant keys): `docs/derived-data-writes.md`.
- The reporting currency and amount conversion (`src/app/modules/banking/amount-conversion/`): `docs/reporting-currency.md`.
- `src/app/modules/file-import/`, `src/app/modules/import-reminders/`, and sync's handling of imported rows (`src/app/modules/banking/sync/sync-sweep.ts`, the takeover in `src/app/modules/banking/transactions/bank-transaction-persistence.service.ts`): `docs/file-import.md`.
- `src/app/modules/banking/categorization/`: `docs/categorization.md`; its `limits/`: `docs/ai-limits.md`.
- `src/app/modules/banking/bank-logos/`: `docs/bank-logos.md`.
- `src/app/modules/banking/merchant-logos/`: `docs/merchant-logos.md`. Logos are for display and merchant spending totals only: categories, merchant keys and recurring payments never read them. Recurring detection reads only the merchant's identified `kind`.
- `src/app/modules/banking/recurring/`: `docs/recurring-detection.md`.
- `src/app/modules/auth/`, `src/app/core/session/`, `src/app/core/personal-access-token/` and `src/app/modules/data-export/`: `docs/auth-and-sessions.md`; `src/app/modules/auth/sign-up/`: `docs/sign-up.md`.
- A new refusal, error code or error class: `docs/errors.md`. A new or changed request limit: `docs/request-limits.md`.
- `packages/contracts`: its `README.md`; the banks in `BANK_LIST`: its `docs/bank-sources.md`.
- Anything calling Enable Banking or Claude, or tests that mock them: `docs/provider-testing.md`.
- E2E setup, test helpers, seeds, Compose stacks, `NODE_ENV`, image consumers: `docs/e2e-and-seeding.md`.
- `Dockerfile`, migrations: `docs/migrations-and-image.md`. Deploy scripts, host units and staging: root `ops/README.md`.
- `src/app/modules/banking/mcp/` and the hosted MCP endpoint: `docs/mcp.md`.
- `src/app/modules/closed-tasks/`: `docs/closed-tasks.md`.
- `src/app/modules/operator/` and the account counts (`src/app/modules/account/account-counts.ts`): `docs/operator-and-account-counts.md`.

## Commands and traps

- `lint` and `format` rewrite files. Run Prettier only on files you changed.
- Run known unit files with `npx jest --runTestsByPath <file> --runInBand` and E2E files with `npm run test:e2e -- --runTestsByPath <file>`: a plain path pattern is a regex over absolute paths, so a word in the worktree path can select the whole suite.
- `npm run test:e2e*` gives each checkout its own Compose stack on Docker-assigned ports and removes it when Jest exits, so worktrees run in parallel; two runs in one checkout still share it. Each spec file's boot drops the test schema, so never point `.env.test` at a database you care about.
- `npm run db:seed` truncates and recreates the `public` schema: run it only against a disposable database.
- The `input` sections of `src/app/modules/banking/categorization/providers/claude-categorization-contract.json` are generated (`npm run contract:input`); see `docs/categorization.md` before editing it.

## Tests

- E2E first: prove ownership, cascades, locking, delivery and queue behavior against real PostgreSQL, Redis and Mailpit. Unit tests are for ordering invariants before side effects, fault injection and pure functions over provider payloads; drop mocked wiring tests once E2E covers the property.
- Don't test sign-in or access to another account's data per route: `test/e2e/auth/auth-guard.e2e.spec.ts` and `test/e2e/security/cross-account.e2e.spec.ts` cover every route.
- Use `it.each` tables for validation cases.
- A TypeORM `select: false` column is `undefined` on every plain find, so asserting it is `undefined` proves nothing; assert a selected companion column or `addSelect` it.
- Compare database read-backs, not the object `save` returned: `numeric` columns change string scale on the first read.
- Dates a test compares with the run date (sync windows, "more than N days back") derive from it: `addDays(dateInAppTimeZone(new Date()), -n)`. A fixed date passes until the calendar reaches it, then fails every PR at once.
- Mocked provider replies answer by the account or request they belong to, not by call order: rows saved together share a `createdAt`, so a read ordered by it alone can return them in either order.

## Code rules

- When a service moves into `core`, move the smallest shared contract (response type, error code, message constant) down with it, and type-check the test files too: the Nest build (`tsconfig.build.json`) excludes them.
- HTTP request and response shapes come from `@wisp/contracts` (root `packages/contracts`). Controllers declare return types with them. Request bodies and queries are checked by the contract's zod schema through the API's validation pipe. Neither request nor response shapes are redefined in the API. Rerun `npm run contracts:build` after editing the package. Type-check only with `npm run typecheck`: it rebuilds the contracts first and includes the test files, while a bare `tsc` reads the contracts' last build and reports errors that aren't there.
- Before writing a date, text or error helper, look in `src/app/core` and `banking.utils.ts`. One name has one meaning everywhere.
- Use Nest's own mechanism before writing one.
- Raw SQL is read through `rawQuery` (`src/app/core/database/raw-query.ts`).
- Every account-owned query includes the user's account id, through the owner helpers (`createOwnerScopedQuery`, `ownedBankAccountSql`, `ownedTransactionSql`, and `ownedImportSql` for rows owned through their import).
- Queue changes touch the feature's `*-queue.constants.ts` file and its processor/service together; `src/app/core/queue/` holds the shared connection and the email queue's constants. Jobs carry ids, never financial payloads.
- Code for one bank goes in a file named after the bank, and a general file never holds a bank's rule. Where file import's files go: `docs/file-import.md`, "Folders".
- A function that runs steps in a fixed order reads as a list of named steps.
